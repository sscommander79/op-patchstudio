# N9 settings clipping and focus — final implementation verification

Original base: `630693df1c5eadde64e93434436074208268d175`. Branch: `harness/studio-landing`. Final source fix: `dd5ac096f53cbbaf13b2d7b3328168d0768c3ba3`.

Verified for the requested Chromium matrix: 8/8 settings cases, 184/184 paint captures, 1,834 unit tests, 162 companion e2e tests, production build, and 12/12 unchanged visual baselines pass. The implementation is ready for integration-owner review; no required verification check remains failed.

This final continuation implements the lead-approved remedy in the existing ≤480px select focus rule: preserve graphite ink, add `transition-property: none`, and alias `--cds-field-hover` to `--studio-system-recess`. The inaccurate local comment was corrected. No other application source or existing test assertion changed in this continuation. The focused-hover background change is expressly approved; audio behavior, copy, exports and unfocused hover remain unchanged. No baseline or `.github/` file changed, and nothing was pushed.

## Confirmed cause and corrected earlier interpretation

The supplied [independent diagnosis report](../../../device-check-630693d/diag/REPORT.md) and [robust-candidate.css](../../../device-check-630693d/diag/robust-candidate.css) establish two separate native-select issues:

1. **Transient first frame:** Carbon transitions the outline for 70ms from transparent to the opaque scheme colour. The graphite override already wins the static cascade. The earlier worker report incorrectly attributed the immediate transparent reading to transparent select text or an ineffective colour override; that interpretation is superseded. The select text is opaque, and the old outline becomes opaque after the transition. Disabling the outline transition makes the required ring paint immediately; the collector does not wait for a colour fade to finish.
2. **Focused hover:** in dark mode Carbon's `--cds-field-hover` resolves to `#e8e8e8`; the light OP-XY ring then has only about 1.05:1 contrast. The scoped alias keeps the focused-hover background on the existing scheme recess. It changes no rectangles and has no effect on unfocused hover.

The diagnosis contains matching-rule/CDP evidence, transition frames, actual keyboard checks and runtime-injected candidate results. Those runtime results justified the lead's exact source change; the fresh source-build checks below independently verify the implemented version. The generic 2px, −5px inset focus geometry is preserved.

## Original F01/F02 causes and accepted reflow base

- **F01:** hidden disclosure ancestors concealed content exceeding narrow nested boxes. Rem-based nested padding reduced space further with doubled text. `AudioFormatControls` defaults its `isMobile` prop to false and the caller does not pass it, so its fields stayed in a row. Carbon select padding, headings and buttons also exceeded the content width. The existing accepted clipping base stacks format fields, widens selects and wraps headings/buttons within the panel.
- **F02:** the fixed `100px 1fr` drum playmode row and global slider minimum widths, endpoint labels and gaps exceeded the nested width, including at normal text. Multisample select wrappers, flex-start columns, clipped advanced bodies, fixed-height envelope select and non-wrapping envelope/knob rows compounded the doubled-text problem. The accepted base stacks labels/controls, keeps slider endpoints inside their box beneath the track, and reflows the envelope rows/knobs.
- **Original focus geometry:** the complete diagnostic run at `63aadad` found 12 failing controls across six cases, all viewport-bottom overshoots from outward rings; no ancestor failed in that run. The inset ring resolves those bounds without changing the assertion's 1px tolerance. [Original complete diagnostic table](../../../device-check-630693d/fix-evidence/focus-diagnosis-table.txt).

## Files and scope

| File | Purpose since the original base |
| --- | --- |
| `tests/e2e/settings-clipping.spec.ts` | Eight real-audio cases: drum/multisample × Field/OP-XY × 16px/32px at 390×844. Opens both disclosures and every custom subsection. Measures visible text/control bounds, zero horizontal scroll and focused outline bounds. Complete failure diagnostics retain control, width/offset, ancestor/viewport, overflow axes and per-side excess. |
| `src/styles/studio.css` | Narrow settings reflow, inset focus geometry, and the final approved immediate-select/hover paint declarations. This is the only application source touched in the final continuation. |
| `src/components/drum/DrumPresetSettings.tsx` | Existing reflow class for playmode. |
| `src/components/multisample/MultisamplePresetSettings.tsx` | Existing reflow classes for select wrappers and control columns. |
| `src/components/common/AudioFormatControls.tsx` | Existing format layout class. |
| `src/components/common/AudioProcessingSection.tsx` | Existing processing panel/heading classes. |
| `src/components/common/ADSREnvelope.tsx` | Existing envelope header/preset classes. |
| `src/components/common/FourKnobControl.tsx` | Existing knob-row class. |
| `docs/landing/N9fix-report.md` | This final report and evidence links. |

The external [paint collector](../../../device-check-630693d/fix-evidence/capture-focus.mjs) was extended rather than changing the CI spec's pass condition. Its prior version is preserved as [capture-focus-132f832.mjs](../../../device-check-630693d/fix-evidence/capture-focus-132f832.mjs). The main spec still fails on any text/control/focus bounds violation using the original 1px tolerance. No delay was added to its focus assertion.

## Red/green history and preserved stops

| Stage | Evidence/result |
| --- | --- |
| Original base, regression committed first in `f9bcd22` | [red.log](../../../device-check-630693d/fix-evidence/red.log): 8 failed. |
| Original clipping/focus stop | [fix-attempt-2.log](../../../device-check-630693d/fix-evidence/fix-attempt-2.log): 7 failed / 1 passed. The stopped report remains in `9e4bd3d`. |
| Complete focus diagnostics before inset rule | [focus-diagnosis.log](../../../device-check-630693d/fix-evidence/focus-diagnosis.log): 6 failed / 2 passed; all 12 failing-control records preserved. |
| Previous geometry-green, immediate-paint-red candidate | [focus-capture-final.log](../../../device-check-630693d/fix-evidence/focus-capture-final.log) and [old paint JSON](../../../device-check-630693d/fix-evidence/focus-light-dark-after/focus-paint.json). The stopped report remains in `132f832`; its persistent-transparency explanation is corrected above. |
| Independent diagnosis and runtime remedy | [REPORT.md](../../../device-check-630693d/diag/REPORT.md): Carbon transition and dark focused-hover defect confirmed; lead approves exact remedy. |
| Final implemented source | Fresh passing output below. Earlier failures were preserved, not overwritten or hidden. |

## Fresh verification output

### Eight-case production Chromium regression

```text
$ N9FIX_FOCUS_EVIDENCE_DIR=../device-check-630693d/fix-evidence/final-settings-focus npm run test:e2e:production -- tests/e2e/settings-clipping.spec.ts --project=chromium --workers=2
8 passed (19.0s)
exit 0
```

[Full output](../../../device-check-630693d/fix-evidence/final-settings.log). Both root sizes, both instruments and both appearances pass all text/control clipping, document-width and focus-boundary assertions. Raw focus measurements are in [final-settings-focus](../../../device-check-630693d/fix-evidence/final-settings-focus/).

### Immediate focus and simultaneous hover paint

```text
$ node ../device-check-630693d/fix-evidence/capture-focus.mjs
{
  "captures": 184,
  "representative": 24,
  "selectFocus": 80,
  "selectHover": 80,
  "minimumContrast": 8.583904765872989,
  "minimumSelectContrast": 11.421766816408637,
  "failures": []
}
184 captures passed: 24 representative, 80 select-focus, 80 focused-hover; contrast >= 3:1
exit 0
```

[Full paint output](../../../device-check-630693d/fix-evidence/final-paint.log) · [summary](../../../device-check-630693d/fix-evidence/final-focus-paint/summary.json) · [every measurement and screenshot name](../../../device-check-630693d/fix-evidence/final-focus-paint/focus-paint.json).

The collector checks all four enabled visible Carbon selects in drum and all six in multisample at 16px and 32px, across both schemes and appearances: **80 focused + 80 focused-hover observations**. It also captures 24 representative controls (playmode, Processing, and import/envelope controls). All have active focus, `:focus-visible`, a solid 2px outline at −5px, and ≥3:1 alpha-composited contrast. All scoped Carbon selects report `transition-property: none` and opaque, non-gradient backgrounds. The collector reads paint after focus/hover without waiting for a colour transition. It uses programmatic focus following keyboard modality; the independent diagnosis additionally tested real keyboard returns. Fresh contexts block service workers so captures use the current production assets.

| Scheme / appearance | Focus and focus-hover background | Select contrast (both instruments and root sizes) |
| --- | --- | --- |
| light / Field | `rgb(222, 222, 215)` | 11.962091:1 |
| light / OP-XY | `rgb(226, 226, 226)` | 15.002846:1 |
| dark / Field | `rgb(48, 52, 49)` | 11.421767:1 |
| dark / OP-XY | `rgb(30, 30, 30)` | 14.239918:1 |

These are Chromium checks for the requested browser matrix, not device/hardware acceptance.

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
Duration 20.84s
exit 0
```

[Full check output](../../../device-check-630693d/fix-evidence/final-check.log).

### Production build

```text
$ npm run build
> tsc -b && vite build && npm run verify:pwa
> op-patchstudio@0.16.0 verify:pwa
> node scripts/verify-pwa-build.mjs
Verified 89 unique precache URLs; 10 stable public assets have content revisions; lifecycle v0.16.0-mxm4qmxf-c4492127-e26a-46d3-a364-f477ed10f422 owns its cache identity.
exit 0
```

[Full build output](../../../device-check-630693d/fix-evidence/final-build.log), including existing Sass deprecation notices and bundle sizes.

### Companion production Chromium specs

```text
$ npm run test:e2e:production -- tests/e2e/large-text-controls.spec.ts tests/e2e/studio-appearance.spec.ts tests/e2e/studio-light-appearance.spec.ts tests/e2e/toolbar-layout-stability.spec.ts --project=chromium --workers=2
Running 162 tests using 2 workers
162 passed (1.6m)
exit 0
```

[Full companion output](../../../device-check-630693d/fix-evidence/final-related-e2e.log).

### Unchanged visual baselines

```text
$ npm run test:visual
12 passed (38.4s)
exit 0
$ git diff --name-only 630693d -- tests/visual/studio-visual.spec.ts-snapshots .github
(no output)
```

[Full visual output](../../../device-check-630693d/fix-evidence/final-visual.log). All twelve existing images pass without snapshot updates. No existing assertion was changed.

## Before/after screenshots and provenance

All new captures are under `device-check-630693d/fix-evidence/`; none are staged in the repository. There are 184 distinct final paint screenshots. The hover-before image below is an unchanged copy of `diag/hover-active.png`; all original diagnosis files remain read-only. Final screenshots were visually inspected for a visible inset ring on the scheme-appropriate field.

| Surface | Before | Final after |
| --- | --- | --- |
| Dark OP-XY multisample focused-hover defect | [1.05:1 focused hover](../../../device-check-630693d/fix-evidence/final-hover-before.png) | [32px focused hover](../../../device-check-630693d/fix-evidence/final-focus-paint/dark-opxy-multisample-32-playmode-all-selects-hover.png) |
| Field drum playmode, doubled text | [prior focus capture](../../../device-check-630693d/fix-evidence/focus-before/drum-field-32-2.png) | [light focused hover](../../../device-check-630693d/fix-evidence/final-focus-paint/light-field-drum-32-preset-playmode-all-selects-hover.png) |
| Field multisample playmode, doubled text | [prior focus capture](../../../device-check-630693d/fix-evidence/focus-before/multisample-field-32-3.png) | [dark focused hover](../../../device-check-630693d/fix-evidence/final-focus-paint/dark-field-multisample-32-playmode-all-selects-hover.png) |
| OP-XY multisample playmode, doubled text | [prior focus capture](../../../device-check-630693d/fix-evidence/focus-before/multisample-opxy-32-3.png) | [light focused hover](../../../device-check-630693d/fix-evidence/final-focus-paint/light-opxy-multisample-32-playmode-all-selects-hover.png) |

The original F01/F02 layout evidence remains in [before](../../../device-check-630693d/fix-evidence/before/) and [after](../../../device-check-630693d/fix-evidence/after/). That older `after/` folder records the lead-accepted clipping base; the final focus images are in [final-focus-paint](../../../device-check-630693d/fix-evidence/final-focus-paint/). Before/after pairs show different historical focus/hover states as labelled; no image is a replacement visual baseline.

## Repository closeout

The final source fix is one commit and this report update is a separate commit, both with the required Codex co-author trailer. Commits remain on `harness/studio-landing`; no push or integration occurred. Only the pre-existing `output/playwright/opxy-light-20260930/` folder remains untracked and was never staged. The owned preview server was stopped. Independent review and integration remain with the dispatching owner.

The complete post-report repository receipt is [git-state.log](../../../device-check-630693d/fix-evidence/git-state.log):

```text
git log --oneline 630693d..HEAD
git status --porcelain
```
