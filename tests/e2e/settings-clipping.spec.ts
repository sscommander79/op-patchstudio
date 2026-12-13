import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { test, expect, type Locator } from './control-audit-test';
import { applyAudioImport } from './import-helpers';
import { expectDrumLoaded, expectMultisampleLoaded, openAdvanced } from './workspace-actions';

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

for (const instrument of ['drum', 'multisample'] as const)
  for (const appearance of ['field', 'opxy'] as const)
    for (const fontSize of [16, 32]) {
      test(`settings fit 390px ${instrument} ${appearance} ${fontSize}px`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.addInitScript((appearance) => {
          localStorage.setItem('opstudio-appearance', appearance);
          localStorage.setItem('opstudio-theme', 'light');
        }, appearance);
        await page.goto(`/#/studio/${instrument}`);
        if (instrument === 'drum') {
          await page.getByText('Advanced settings +', { exact: true }).click();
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
        const offlineNotice = page.getByRole('button', { name: 'Got it', exact: true });
        if (await offlineNotice.isVisible()) await offlineNotice.click();
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, fontSize);
        await openAdvanced(page, /Audio output and processing/);
        await openAdvanced(page, /Preset and performance settings/);
        for (const header of await page
          .locator('.studio-settings-section-header[aria-expanded="false"]')
          .all())
          await header.click();
        const disclosures = page.locator('details.studio-advanced-disclosure[open]');
        await expect(disclosures).toHaveCount(2);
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
            await disclosure.locator('summary').scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(
                process.env.N9FIX_EVIDENCE_DIR,
                `${instrument}-${appearance}-${fontSize}-${index}.png`,
              ),
            });
          }
          if (instrument === 'multisample') {
            await page.locator('.studio-envelope-header').scrollIntoViewIfNeeded();
            await page.screenshot({
              path: path.join(
                process.env.N9FIX_EVIDENCE_DIR,
                `${instrument}-${appearance}-${fontSize}-envelope.png`,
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
        for (const control of await disclosures
          .locator('button:enabled, select:enabled, input:enabled, summary, [tabindex="0"]')
          .all()) {
          if (!(await control.isVisible())) continue;
          if (await control.evaluate((el) => getComputedStyle(el).clip !== 'auto')) continue;
          await control.scrollIntoViewIfNeeded();
          await control.focus();
          expect(
            await control.evaluate((el) => {
              const r = el.getBoundingClientRect(),
                s = getComputedStyle(el);
              const extent = Math.max(0, parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset));
              if (
                r.left - extent < -1 ||
                r.right + extent > innerWidth + 1 ||
                r.top - extent < -1 ||
                r.bottom + extent > innerHeight + 1
              )
                return false;
              for (let a = el.parentElement; a; a = a.parentElement) {
                const style = getComputedStyle(a),
                  b = a.getBoundingClientRect();
                if (
                  /hidden|clip|auto|scroll/.test(style.overflowX) &&
                  (r.left - extent < b.left - 1 || r.right + extent > b.right + 1)
                )
                  return false;
                if (
                  /hidden|clip|auto|scroll/.test(style.overflowY) &&
                  a !== document.body &&
                  a !== document.documentElement &&
                  (r.top - extent < b.top - 1 || r.bottom + extent > b.bottom + 1)
                )
                  return false;
              }
              return true;
            }),
            `focus outline fits: ${(await control.getAttribute('id')) ?? (await control.getAttribute('aria-label')) ?? (await control.textContent())}`,
          ).toBe(true);
        }
      });
    }
