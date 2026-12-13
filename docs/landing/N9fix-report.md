# N9 settings reflow — cold-review corrections verified

Original base: `630693df1c5eadde64e93434436074208268d175`. Reviewed candidate: `e2ed28f`. Branch: `harness/studio-landing`.

All four should-fixes and N2/N7 are addressed. Fresh verification passes: **16 settings cases, 376 focus-target measurements, 72 paint observations, 1,834 unit tests, 162 companion e2e tests, build, and 12 unchanged visual baselines**. Tests, CSS fixes and this report are separate commits. No push or integration occurred; the candidate is ready for the integration owner's re-review.

## Authoritative, portable verification

The committed [settings spec](../../tests/e2e/settings-clipping.spec.ts) is the authoritative regression evidence. It runs in the production Chromium project without the separate device-check folder. It covers drum and multisample × Field and OP-XY × light and dark × 16px and 32px root text, at 390×844.

It checks:

- Visible text/control bounds against clipping ancestors and the viewport, with the original 1px tolerance; zero horizontal document scroll.
- Every visible focus target at least 44px tall; `:focus-visible`, an outline style other than `none`, and outline width at least 2px on every focused control.
- Settled, alpha-composited outline contrast of at least 3:1 for a select, a focused-and-hovered select, Processing button and Carbon slider thumb in every case, plus the small envelope switch in multisample.
- Slider keyboard increment and restoration, preserving its value semantics.
- Re-querying closed subsection headers until none remain, then asserting zero `aria-expanded="false"` headers in the open settings disclosures.
- A closed native drum disclosure or custom multisample section: hidden body, header-only height, and no overlap with following content. A body that remains mounted must also hide/clip every descendant; a zero-height box with visible overflowing descendants fails.

With inset outlines, `extent = max(0, outlineWidth + outlineOffset)` is zero. Consequently the bounds assertion becomes a **box-only check**; it cannot prove that a ring exists. The new positive outline assertions and committed paint/contrast checks cover that gap explicitly. Finite CSS animations are awaited through their `finished` promises rather than an arbitrary sleep.

## Review dispositions

### S1 — visible thumb and small-widget focus

The before inventory confirmed 14px unfocused Carbon thumbs at normal text. The reviewed inset ring also measured 1:1 against the thumb's own fill in multisample. The envelope switch was another small target: 32×16px, with a 1:1 inset ring in the tested multisample states.

The generic −5px inset rule now excludes both slider and switch roles. `:where(...)` keeps that exclusion from increasing specificity and displacing the select-specific graphite rule. These widgets receive their own 2px ring at −2px around the larger target.

A Carbon thumb now has a **44×44px interactive/focus target**, with a separate compact decorative thumb centered over the unchanged slider position. The envelope switch similarly retains its 32×16px track/knob graphics inside a 44×44px target. Decorative pseudo-elements do not intercept pointer events. Additional slider-row padding keeps the larger targets inside their panel. The application event handlers and export logic are unchanged.

The committed spec measured 44×44px thumbs, visible outlines and no bounds failures. Focused-thumb screenshots were inspected in all four appearance/scheme combinations. Minimum thumb contrast across both instruments and both font sizes:

| Appearance | Scheme | Thumb contrast |
| --- | --- | ---: |
| Field | light | 15.065154:1 |
| Field | dark | 13.631447:1 |
| OP-XY | light | 17.515489:1 |
| OP-XY | dark | 15.870466:1 |

### S2 — 44px touch-target floor

The reviewed build measured 40px selects/Processing buttons, roughly 39px section headers, the 16px envelope switch, and a 36px randomize button. The narrow select and Carbon-button rules now use `max(2.5rem, 44px)`. Scoped minimum sizes also cover custom focus targets and buttons, including randomize and section headers. The thumb and switch targets are enlarged without enlarging their compact track/dot graphics to fill the whole hit area.

All **376 visible focus-target observations** meet the 44px height floor; minimum measured height is exactly 44px. Intentionally hidden inputs and disabled/nonfocusable controls are not counted as visible focus targets.

### S3 — missing-ring detection and portable evidence

Every focused control must now match `:focus-visible`, have a non-`none` outline and width ≥2px. The reduced paint matrix lives in the committed spec and covers both schemes and appearances at both text sizes. It fails on missing/transparent paint and contrast below 3:1. It measures against the effective flat background behind the ring, compositing alpha; unsupported gradient backgrounds fail explicitly.

| Paint target | Observations | Minimum contrast |
| --- | ---: | ---: |
| Select | 16 | 11.421767:1 |
| Focused + hovered select | 16 | 11.421767:1 |
| Processing button | 16 | 13.576785:1 |
| Slider thumb | 16 | 13.631447:1 |
| Envelope switch | 8 | 13.631447:1 |

All external evidence references below are plain-text local notes. Repository readers can reproduce the authoritative spec without those local files.

### S4 — subsection coverage and closed-state isolation

The opener re-queries after each click, including newly revealed headers, and asserts zero closed subsection headers before inspecting content. Every one of the 16 cases also closes a section and checks its body and the following content.

The multisample Advanced body is unmounted when closed, so no source change to collapse behavior was needed. Native drum disclosure content remains hidden when its details element closes. The committed assertions passed for both implementations and detected no overlap. No collapse animation, state logic or behavior changed.

### N2 — Carbon field-token alias

The focused-hover alias is now `--cds-field-hover: var(--cds-field)`. The committed focus-plus-hover contrast matrix passes in all combinations, with a minimum of 11.421767:1. This retains Carbon's field colour ownership rather than naming the Studio recess directly.

### N7 — new classes and bounds wording

The className additions listed below are **new reflow classes added since the original base**. They are not pre-existing design-system surfaces. The box-only limitation of inset bounds checking is stated above; S3 adds the missing positive-paint checks.

## Original findings and corrected history

- **F01:** hidden disclosure ancestors concealed overflowing audio controls. Nested rem padding reduced width further at doubled text; `AudioFormatControls` defaults `isMobile` to false and its caller does not pass it, retaining a narrow three-field row. Carbon select padding, headings and buttons also exceeded the available box. Reflow stacks the fields and wraps content within the panel.
- **F02:** the fixed drum playmode row, slider minimum widths plus endpoint labels/gaps, constrained multisample wrappers and non-wrapping envelope rows exceeded the nested width. Reflow stacks labels/controls, puts slider endpoints inside the box, and stacks/reflows envelope controls and knobs.
- **Focus paint, earlier stage:** the independent diagnosis established that the native select's transparent first frame was Carbon's 70ms outline transition. The graphite declaration already won; the earlier transparent-text/persistent-transparency interpretation was wrong. The preceding approved fix removed that focused transition. The dark focused-hover defect was a separate field-hover colour mismatch, now addressed using the Carbon field token.

Earlier stop records and failed runs are preserved in history. This review strengthens the previously insufficient geometry-only focus acceptance; it does not hide the earlier failures.

## Files changed since the original base

| File | Purpose |
| --- | --- |
| [settings-clipping.spec.ts](../../tests/e2e/settings-clipping.spec.ts) | Node-owned 16-case geometry, targets, positive focus, contrast, coverage and closed-state regression. |
| [studio.css](../../src/styles/studio.css) | Narrow settings reflow, target sizes and widget focus paint; the only production source touched in this review correction. |
| `src/components/drum/DrumPresetSettings.tsx` | New playmode reflow class. |
| `src/components/multisample/MultisamplePresetSettings.tsx` | New select-wrapper and control-column reflow classes. |
| `src/components/common/AudioFormatControls.tsx` | New audio-format layout class. |
| `src/components/common/AudioProcessingSection.tsx` | New panel/heading reflow classes. |
| `src/components/common/ADSREnvelope.tsx` | New envelope header/preset reflow classes. |
| `src/components/common/FourKnobControl.tsx` | New knob-row reflow class. |
| `docs/landing/N9fix-report.md` | Review dispositions, portable reproduction and verification output. |

## Red / green evidence

The original eight-case regression was committed before the first layout fix and failed all eight on the original base. For this review, the strengthened 16-case run failed all 16 on the reviewed build before the CSS corrections. Tests were committed first in `e913da8`.

```text
$ npm run test:e2e:production -- tests/e2e/settings-clipping.spec.ts --project=chromium --workers=2
16 failed
```

The first post-fix run passed all 16. No tolerance or pre-existing assertion was weakened.

## Fresh verification output

### Settings spec — all cases

```text
$ npm run test:e2e:production -- tests/e2e/settings-clipping.spec.ts --project=chromium --workers=2
Running 16 tests using 2 workers
16 passed (43.5s)
exit 0
```

The recorded local run additionally set `N9FIX_FOCUS_EVIDENCE_DIR` to save screenshots and JSON. This optional path has no effect on assertions; the spec attaches its diagnostics to the Playwright report regardless.

### Typecheck, lint and unit tests

```text
$ npm run typecheck && npm run lint && npm test
> op-patchstudio@0.16.0 typecheck
> tsc -b --pretty false
> op-patchstudio@0.16.0 lint
> eslint .
> op-patchstudio@0.16.0 test
> vitest --run
Test Files  171 passed (171)
Tests  1834 passed (1834)
Duration 19.78s
exit 0
```

### Production build

```text
$ npm run build
> tsc -b && vite build && npm run verify:pwa
> op-patchstudio@0.16.0 verify:pwa
> node scripts/verify-pwa-build.mjs
Verified 89 unique precache URLs; 10 stable public assets have content revisions; lifecycle v0.16.0-mxm5me31-657fbc82-eb0e-4adb-be33-3ff9661dc461 owns its cache identity.
exit 0
```

### Related production Chromium specs

```text
$ npm run test:e2e:production -- tests/e2e/large-text-controls.spec.ts tests/e2e/studio-appearance.spec.ts tests/e2e/studio-light-appearance.spec.ts tests/e2e/toolbar-layout-stability.spec.ts --project=chromium --workers=2
Running 162 tests using 2 workers
162 passed (1.6m)
exit 0
```

### Unchanged visual baselines

```text
$ npm run test:visual
12 passed (39.1s)
exit 0
$ git diff --name-only 630693d -- tests/visual/studio-visual.spec.ts-snapshots .github
(no output)
```

No snapshot updates were run. No application copy, event-handler logic, export format or `.github/` file changed. The only interaction-size changes are the reviewed touch targets; slider keyboard increment/restoration is exercised by the spec. Verification covers the requested Chromium matrix, not hardware acceptance.

## Local evidence notes (not required to reproduce the spec)

Paths below are relative to the separate, uncommitted `device-check-630693d` directory on the author's machine. These are supplemental local artifacts, not repository links or the authoritative CI contract.

- Local evidence (not in repo): `fix-evidence/review-before/inventory.json` and `fix-evidence/review-before/*-thumb.png` — before sizes and focused-thumb paint in all schemes/appearances.
- Local evidence (not in repo): `fix-evidence/review-red.log` — all 16 strengthened cases fail before the CSS fix.
- Local evidence (not in repo): `fix-evidence/review-green-1.log` — all 16 pass on the first post-fix attempt.
- Local evidence (not in repo): `fix-evidence/review-green/summary.txt` — 376 target observations, minimum height 44px; 72 paint observations, minimum contrast 11.421767:1.
- Local evidence (not in repo): `fix-evidence/review-green/*-paint.json`, `*-slider-thumb.png`, `*-envelope-switch.png`, and `*-closed.png` — after paint and closed-state evidence for every case.
- Local evidence (not in repo): `fix-evidence/review-check.log`, `review-build.log`, `review-related-e2e.log`, `review-visual.log` — complete fresh verification output, including existing build deprecation notices.
- Local evidence (not in repo): `diag/REPORT.md` and `diag/robust-candidate.css` — preceding native-select transition/hover diagnosis; original files were not changed.
- Local evidence (not in repo): `fix-evidence/before/` and `fix-evidence/after/` — original F01/F02 reflow before/after captures; older `after/` images record the earlier clipping base, not this reviewed focus candidate.

For example, before/after focused thumb images are `fix-evidence/review-before/light-field-drum-thumb.png` and `fix-evidence/review-green/drum-field-light-16-slider-thumb.png`. The corresponding dark OP-XY multisample pair is `fix-evidence/review-before/dark-opxy-multisample-thumb.png` and `fix-evidence/review-green/multisample-opxy-dark-16-slider-thumb.png`. After images for Field dark and OP-XY light were also visually inspected.

## Commit and working-tree closeout

- Tests: `e913da8`, committed before source fixes.
- CSS fixes: `077525ba5c951606a8a89e2c7470c61d0b91dda5`.
- Report: separate subsequent commit, with the same required Codex co-author trailer.

All work remains on `harness/studio-landing`. No push was run. Only the pre-existing untracked `output/playwright/opxy-light-20260930/` directory remains; it was never staged. Owned preview/test servers stopped when their runs ended. The integration owner retains re-review and integration responsibility.

Final post-report commands:

```text
git log --oneline 630693d..HEAD
git status --porcelain
```

Local evidence (not in repo): `fix-evidence/git-state.log` contains their complete output after the report commit.
