import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, expect, type Locator } from './control-audit-test';
import { applyAudioImport } from './import-helpers';
import {
  drumAdvanced,
  expectDrumLoaded,
  expectMultisampleLoaded,
  gotoWorkspace,
  openAdvanced,
  openEditorAdvanced,
} from './workspace-actions';

// Adapted from the device-check sweep: measure text as well as controls against every
// clipping ancestor. Vertical document scrolling is allowed; horizontal scrolling is not.
async function clippingFindings(scope: Locator) {
  return scope.evaluate((root) => {
    const findings: string[] = [];
    const describe = (el: Element) =>
      el.id ? `#${el.id}` : `${el.tagName}.${el.className} ${el.getAttribute('aria-label') ?? ''}`;
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (
        !(el instanceof HTMLElement) ||
        !box.width ||
        !box.height ||
        style.visibility === 'hidden' ||
        style.opacity === '0' ||
        style.clip !== 'auto' ||
        style.clipPath !== 'none' ||
        el.closest('.cds--visually-hidden, [role="tooltip"]')
      )
        continue;
      const control = el.matches(
        'button, input, select, summary, [role="slider"], [role="switch"], [role="button"]',
      );
      const rects: DOMRect[] = control ? [box] : [];
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...range.getClientRects());
      }
      for (const rect of rects) {
        const label = `${describe(el)} ${el.textContent?.trim().slice(0, 70)}`;
        if (rect.left < -1 || rect.right > innerWidth + 1)
          findings.push(`${label}: viewport overflow`);
        // Include the text's own box: a button fitting its panel can still clip its label.
        for (
          let ancestor: Element | null = control && rect === box ? el.parentElement : el;
          ancestor;
          ancestor = ancestor.parentElement
        ) {
          const s = getComputedStyle(ancestor),
            b = ancestor.getBoundingClientRect();
          const x = /hidden|clip|auto|scroll/.test(s.overflowX);
          const y =
            /hidden|clip|auto|scroll/.test(s.overflowY) &&
            ancestor !== document.body &&
            ancestor !== document.documentElement;
          if (
            (x && (rect.left < b.left - 1 || rect.right > b.right + 1)) ||
            (y && (rect.top < b.top - 1 || rect.bottom > b.bottom + 1))
          )
            findings.push(`${label}: clipped by ${describe(ancestor)}`);
        }
        if (rect.left < box.left - 1 || rect.right > box.right + 1)
          findings.push(`${label}: text exceeds its own box`);
      }
      if (el instanceof HTMLSelectElement) {
        const context = document.createElement('canvas').getContext('2d')!;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const available =
          el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        if (context.measureText(el.selectedOptions[0].text).width > available + 1)
          findings.push(`${describe(el)}: selected text does not fit`);
      }
    }
    return [...new Set(findings)];
  });
}

async function settleFocus(control: Locator) {
  await control.evaluate(async (el) => {
    await Promise.all(
      el
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

async function focusPaint(control: Locator, hovered = false) {
  await control.scrollIntoViewIfNeeded();
  await control.focus();
  if (hovered) await control.hover();
  await settleFocus(control);
  return control.evaluate((el) => {
    const style = getComputedStyle(el);
    type RGBA = [number, number, number, number];
    const parse = (value: string): RGBA => {
      const numbers = value.match(/[\d.]+/g)?.map(Number);
      if (!numbers || numbers.length < 3) throw new Error(`Unsupported paint colour: ${value}`);
      return [numbers[0], numbers[1], numbers[2], numbers[3] ?? 1];
    };
    const over = (foreground: RGBA, background: RGBA): RGBA => {
      const alpha = foreground[3] + background[3] * (1 - foreground[3]);
      return [0, 1, 2]
        .map((index) =>
          alpha
            ? (foreground[index] * foreground[3] +
                background[index] * background[3] * (1 - foreground[3])) /
              alpha
            : 0,
        )
        .concat(alpha) as RGBA;
    };
    const layers: RGBA[] = [];
    for (let ancestor: Element | null = el; ancestor; ancestor = ancestor.parentElement) {
      const computed = getComputedStyle(ancestor);
      const colour = parse(computed.backgroundColor);
      if (colour[3]) {
        if (computed.backgroundImage !== 'none')
          throw new Error('Focus contrast needs a flat painted background');
        layers.push(colour);
      }
      if (colour[3] === 1) break;
    }
    const background = layers
      .reverse()
      .reduce((back, front) => over(front, back), [255, 255, 255, 1] as RGBA);
    const ink = over(parse(style.outlineColor), background);
    const luminance = (rgba: RGBA) =>
      rgba
        .slice(0, 3)
        .map((value) => {
          const s = value / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        })
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const a = luminance(ink),
      b = luminance(background),
      rect = el.getBoundingClientRect();
    return {
      name: el.id || el.getAttribute('aria-label') || el.textContent?.trim(),
      active: document.activeElement === el,
      focusVisible: el.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: parseFloat(style.outlineWidth),
      outlineOffset: parseFloat(style.outlineOffset),
      outlineColor: style.outlineColor,
      background,
      contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      width: rect.width,
      height: rect.height,
    };
  });
}

for (const instrument of ['drum', 'multisample'] as const)
  for (const appearance of ['field', 'opxy'] as const)
    for (const theme of ['light', 'dark'] as const)
      for (const fontSize of [16, 32]) {
        test(`settings fit 390px ${instrument} ${appearance} ${theme} ${fontSize}px`, async ({
          page,
        }, testInfo) => {
          await page.setViewportSize({ width: 390, height: 844 });
          await page.addInitScript(
            ({ appearance, theme }) => {
              localStorage.setItem('opstudio-appearance', appearance);
              localStorage.setItem('opstudio-theme', theme);
            },
            { appearance, theme },
          );
          await page.goto(`/#/studio/${instrument}`);
          if (instrument === 'drum') {
            await drumAdvanced(page).click();
            await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
            await expectDrumLoaded(page, 10);
            await expect(page.getByText('Studio Seed loaded', { exact: true })).toBeHidden({
              timeout: 10000,
            });
          } else {
            await page
              .getByLabel('choose multisample audio files')
              .setInputFiles(path.resolve('tests/fixtures/task7-audio/original.wav'));
            await applyAudioImport(page);
            await expectMultisampleLoaded(page, 1);
          }
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, fontSize);
          await openAdvanced(page, /Audio output and processing/);
          const preset = await openAdvanced(page, /Preset and performance settings/);
          // A kit has two fold-outs for them. An instrument shows all of it behind its closed line.
          const disclosures = page.locator(
            'details.studio-advanced-disclosure[open], .studio-instrument-advanced',
          );
          await expect(disclosures).toHaveCount(instrument === 'drum' ? 2 : 1);
          const closedHeaders = disclosures.locator(
            '.studio-settings-section-header[aria-expanded="false"]',
          );
          for (let attempt = 0; attempt < 20 && (await closedHeaders.count()); attempt++)
            await closedHeaders.first().click();
          await expect(
            closedHeaders,
            'every newly revealed settings subsection is open',
          ).toHaveCount(0);
          // Capture all failures before asserting so every base case retains useful red evidence.
          const findings: string[] = [];
          for (const disclosure of await disclosures.all())
            findings.push(...(await clippingFindings(disclosure)));
          await testInfo.attach('clipping-findings', {
            body: JSON.stringify(findings, null, 2),
            contentType: 'application/json',
          });
          if (process.env.N9FIX_EVIDENCE_DIR) {
            await mkdir(process.env.N9FIX_EVIDENCE_DIR, { recursive: true });
            for (const [index, disclosure] of (await disclosures.all()).entries()) {
              await disclosure.scrollIntoViewIfNeeded();
              await page.screenshot({
                path: path.join(
                  process.env.N9FIX_EVIDENCE_DIR,
                  `${instrument}-${appearance}-${theme}-${fontSize}-${index}.png`,
                ),
              });
            }
            if (instrument === 'multisample') {
              await page.locator('.studio-envelope-header').scrollIntoViewIfNeeded();
              await page.screenshot({
                path: path.join(
                  process.env.N9FIX_EVIDENCE_DIR,
                  `${instrument}-${appearance}-${theme}-${fontSize}-envelope.png`,
                ),
              });
            }
          }
          expect(
            findings,
            'all visible settings text and controls fit their boxes and clipping ancestors',
          ).toEqual([]);
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
            ),
          ).toBe(0);
          // Keyboard modality makes :focus-visible outlines measurable without activating controls.
          await page.keyboard.press('Tab');
          const focusDiagnostics = [];
          const smallTargets = [];
          for (const control of await disclosures
            .locator('button:enabled, select:enabled, input:enabled, summary, [tabindex="0"]')
            .all()) {
            if (!(await control.isVisible())) continue;
            if (await control.evaluate((el) => getComputedStyle(el).clip !== 'auto')) continue;
            await control.scrollIntoViewIfNeeded();
            await control.focus();
            await settleFocus(control);
            const diagnostic = await control.evaluate((el) => {
              const r = el.getBoundingClientRect(),
                s = getComputedStyle(el);
              const outlineWidth = parseFloat(s.outlineWidth),
                outlineOffset = parseFloat(s.outlineOffset);
              const extent = Math.max(0, outlineWidth + outlineOffset);
              const cssPath = (node: Element) => {
                const parts: string[] = [];
                for (let a: Element | null = node; a && parts.length < 4; a = a.parentElement) {
                  const siblings = a.parentElement
                    ? [...a.parentElement.children].filter((b) => b.tagName === a!.tagName)
                    : [];
                  parts.unshift(
                    `${a.tagName.toLowerCase()}${[...a.classList].map((name) => `.${CSS.escape(name)}`).join('')}:nth-of-type(${siblings.indexOf(a) + 1})`,
                  );
                }
                return parts.join(' > ');
              };
              const name =
                el.id ||
                el.getAttribute('aria-label')?.trim() ||
                el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 80) ||
                cssPath(el);
              const failures: {
                bound: string;
                overflowX: string;
                overflowY: string;
                overshoot: { left: number; right: number; top: number; bottom: number };
              }[] = [];
              const inspect = (
                bound: string,
                b: { left: number; right: number; top: number; bottom: number },
                x: boolean,
                y: boolean,
                overflowX: string,
                overflowY: string,
              ) => {
                const overshoot = {
                  left: x ? Math.max(0, b.left - (r.left - extent)) : 0,
                  right: x ? Math.max(0, r.right + extent - b.right) : 0,
                  top: y ? Math.max(0, b.top - (r.top - extent)) : 0,
                  bottom: y ? Math.max(0, r.bottom + extent - b.bottom) : 0,
                };
                if (Object.values(overshoot).some((value) => value > 1))
                  failures.push({ bound, overflowX, overflowY, overshoot });
              };
              inspect(
                'viewport',
                { left: 0, right: innerWidth, top: 0, bottom: innerHeight },
                true,
                true,
                'viewport',
                'viewport',
              );
              for (let a = el.parentElement; a; a = a.parentElement) {
                const style = getComputedStyle(a),
                  b = a.getBoundingClientRect();
                inspect(
                  `${a.tagName}.${[...a.classList].join('.')}`,
                  b,
                  /hidden|clip|auto|scroll/.test(style.overflowX),
                  /hidden|clip|auto|scroll/.test(style.overflowY) &&
                    a !== document.body &&
                    a !== document.documentElement,
                  style.overflowX,
                  style.overflowY,
                );
              }
              return {
                control: name,
                outlineWidth,
                outlineOffset,
                failures,
                focusVisible: el.matches(':focus-visible'),
                outlineStyle: s.outlineStyle,
                height: r.height,
                width: r.width,
              };
            });
            focusDiagnostics.push(diagnostic);
            if (diagnostic.height < 44) smallTargets.push(diagnostic);
            expect(
              diagnostic.focusVisible,
              `${diagnostic.control}: keyboard focus is visible`,
            ).toBe(true);
            expect(
              diagnostic.outlineStyle,
              `${diagnostic.control}: an outline is painted`,
            ).not.toBe('none');
            expect(
              diagnostic.outlineWidth,
              `${diagnostic.control}: outline is at least 2px`,
            ).toBeGreaterThanOrEqual(2);
            if (
              process.env.N9FIX_FOCUS_EVIDENCE_DIR &&
              (diagnostic.failures.length ||
                /^(Processing|import patch.json|playmode|preset-playmode)$/.test(
                  diagnostic.control,
                ))
            ) {
              await mkdir(process.env.N9FIX_FOCUS_EVIDENCE_DIR, { recursive: true });
              await page.screenshot({
                path: path.join(
                  process.env.N9FIX_FOCUS_EVIDENCE_DIR,
                  `${instrument}-${appearance}-${theme}-${fontSize}-${focusDiagnostics.length}.png`,
                ),
              });
            }
          }
          await testInfo.attach('focus-diagnostics', {
            body: JSON.stringify(focusDiagnostics, null, 2),
            contentType: 'application/json',
          });
          if (process.env.N9FIX_FOCUS_EVIDENCE_DIR) {
            await mkdir(process.env.N9FIX_FOCUS_EVIDENCE_DIR, { recursive: true });
            await writeFile(
              path.join(
                process.env.N9FIX_FOCUS_EVIDENCE_DIR,
                `${instrument}-${appearance}-${theme}-${fontSize}.json`,
              ),
              JSON.stringify(focusDiagnostics, null, 2),
            );
          }
          await page.mouse.move(0, 0);
          const select = disclosures.locator('.cds--select-input').first();
          const button = disclosures.getByRole('button', { name: 'Processing', exact: true });
          const thumb = disclosures.locator('.cds--slider__thumb').first();
          const paint = [];
          for (const [kind, control, hovered] of [
            ['select', select, false],
            ['select-hover', select, true],
            ['button', button, false],
            ['slider-thumb', thumb, false],
            ...(instrument === 'multisample'
              ? [
                  [
                    'envelope-switch',
                    disclosures.getByRole('switch', { name: 'Edit filter envelope' }),
                    false,
                  ] as const,
                ]
              : []),
          ] as const) {
            await page.mouse.move(0, 0);
            const measurement = await focusPaint(control, hovered);
            paint.push({ kind, ...measurement });
            if (process.env.N9FIX_FOCUS_EVIDENCE_DIR)
              await page.screenshot({
                path: path.join(
                  process.env.N9FIX_FOCUS_EVIDENCE_DIR,
                  `${instrument}-${appearance}-${theme}-${fontSize}-${kind}.png`,
                ),
              });
          }
          const originalValue = Number(await thumb.getAttribute('aria-valuenow'));
          await thumb.press('ArrowRight');
          await expect(thumb).toHaveAttribute('aria-valuenow', String(originalValue + 1));
          await thumb.press('ArrowLeft');
          await expect(thumb).toHaveAttribute('aria-valuenow', String(originalValue));
          if (process.env.N9FIX_FOCUS_EVIDENCE_DIR)
            await writeFile(
              path.join(
                process.env.N9FIX_FOCUS_EVIDENCE_DIR,
                `${instrument}-${appearance}-${theme}-${fontSize}-paint.json`,
              ),
              JSON.stringify(paint, null, 2),
            );
          await testInfo.attach('focus-paint', {
            body: JSON.stringify(paint, null, 2),
            contentType: 'application/json',
          });
          expect(
            paint.filter(
              (entry) =>
                !entry.active ||
                !entry.focusVisible ||
                entry.outlineStyle === 'none' ||
                entry.outlineWidth < 2 ||
                entry.contrast < 3,
            ),
            'select, focused-hover select, button, thumb and small switch have visible >=3:1 rings',
          ).toEqual([]);
          expect(
            smallTargets,
            'every visible focusable settings control is at least 44px tall',
          ).toEqual([]);
          expect(
            focusDiagnostics.filter((entry) => entry.failures.length),
            'focus outlines fit: control, outline width/offset, failing bound, overflow axes and overshoot per side (px)',
          ).toEqual([]);
          if (instrument === 'multisample') {
            const header = preset.getByRole('button', { name: 'Advanced settings', exact: true });
            const section = header.locator('xpath=..');
            await header.click();
            await expect(header).toHaveAttribute('aria-expanded', 'false');
            for (const body of await section
              .locator(':scope > div:not(.studio-settings-section-header)')
              .all()) {
              await settleFocus(body);
              await expect(body, 'closed section body stays hidden').toBeHidden();
              expect(
                await body.evaluate((root) =>
                  [...root.querySelectorAll('*')].every((el) => {
                    const s = getComputedStyle(el),
                      r = el.getBoundingClientRect();
                    if (!r.width || !r.height || s.visibility === 'hidden' || s.opacity === '0')
                      return true;
                    let top = r.top,
                      bottom = r.bottom,
                      left = r.left,
                      right = r.right;
                    for (let a = el.parentElement; a; a = a.parentElement) {
                      const style = getComputedStyle(a),
                        box = a.getBoundingClientRect();
                      if (
                        style.display === 'none' ||
                        style.visibility === 'hidden' ||
                        style.opacity === '0'
                      )
                        return true;
                      if (/hidden|clip/.test(style.overflowY)) {
                        top = Math.max(top, box.top);
                        bottom = Math.min(bottom, box.bottom);
                      }
                      if (/hidden|clip/.test(style.overflowX)) {
                        left = Math.max(left, box.left);
                        right = Math.min(right, box.right);
                      }
                    }
                    return bottom <= top || right <= left;
                  }),
                ),
                'no descendant paints outside a collapsed body',
              ).toBe(true);
            }
            expect(
              await section.evaluate((el) => {
                const r = el.getBoundingClientRect(),
                  h = el.firstElementChild!.getBoundingClientRect();
                const next = el.nextElementSibling?.getBoundingClientRect();
                return r.height <= h.height + 2 && (!next || next.top >= r.bottom - 1);
              }),
              'closed custom section contains only its header and does not overlap the next section',
            ).toBe(true);
          } else {
            await preset.locator('summary').click();
            await expect(preset).toHaveJSProperty('open', false);
            await expect(preset.locator(':scope > div')).toBeHidden();
            expect(
              await preset.evaluate((el) => {
                const r = el.getBoundingClientRect(),
                  h = el.querySelector('summary')!.getBoundingClientRect();
                const next = el.nextElementSibling?.getBoundingClientRect();
                return r.height <= h.height + 2 && (!next || next.top >= r.bottom - 1);
              }),
              'closed disclosure hides its body without overlapping following content',
            ).toBe(true);
          }
          if (process.env.N9FIX_FOCUS_EVIDENCE_DIR) {
            await preset
              .locator(instrument === 'drum' ? 'summary' : '[aria-label="Advanced settings"]')
              .scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(
                process.env.N9FIX_FOCUS_EVIDENCE_DIR,
                `${instrument}-${appearance}-${theme}-${fontSize}-closed.png`,
              ),
            });
          }
        });
      }

test('the switch between C3 and C4 keeps its shape at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoWorkspace(page, 'multisample');
  await openEditorAdvanced(page);
  const toggle = page.getByRole('switch', { name: 'c4=60', exact: true }),
    // The finger gets more room than what is drawn.
    size = (part: Locator) =>
      part.evaluate((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { width, height };
      });
  const target = await size(toggle);
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(await size(toggle.locator('> *'))).toEqual({ width: 32, height: 16 });
});
