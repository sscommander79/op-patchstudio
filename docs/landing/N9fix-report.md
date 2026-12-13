# N9 focus continuation — NOT ACCEPTED; stopped on paint verification

Base: `630693df1c5eadde64e93434436074208268d175`; branch `harness/studio-landing`.

The candidate passes the eight-case production Chromium geometry regression at 390×844, but the complete objective is **not achieved**: the native-select focus outline still computes transparent in eight light/dark paint captures. The paint check failed again after the attempted select-colour correction, triggering the lead's two-failure stop condition. No further source fix was attempted. Both instruments, both appearances, normal 16px and doubled 32px root text pass text/control bounds, zero horizontal document scroll, and the original focus-boundary condition. Those passing geometry checks do not establish a visible focus ring. Final companion checks and failed paint evidence are recorded below. Integration and independent review remain the dispatching owner's responsibility; this worker did not push or spawn children.

## Authority and preserved history

The original worker stopped at its two-failure limit and committed the partial candidate in `f9bcd22`, `24900ed`, and `9e4bd3d`. The lead explicitly accepted that work as the base for one additional focus-only attempt. This report supersedes the earlier stop with the continuation's final stopped state; the prior report remains in commit `9e4bd3d`, and all prior red logs remain external. The continuation changes production code only in the existing narrow settings focus rules in `src/styles/studio.css`.

No behavior, copy, export format, existing assertion, visual baseline, or `.github/` file changed. No push was run. Files were staged explicitly; `output/` was never staged. Vault navigation was read earlier; no matching project page existed, and no vault page was created outside the assigned worker scope.

## Root causes and fixes

- **F01, audio output/processing:** nested rem padding reduces the panel's content width further at doubled text, while hidden disclosure ancestors conceal the excess. `AudioFormatControls` defaults `isMobile` to false and its caller does not pass it, leaving three format fields in a row. Carbon select padding also consumes a large share of the available width. The accepted base candidate stacks the format fields and wraps headings/buttons, with smaller narrow-panel padding and full-width selects.
- **F02, preset/performance and envelope:** drum playmode has a fixed `100px 1fr` label/control row. Global slider minimum widths plus Carbon endpoint labels/gaps exceed the nested box, including at normal text. Limited select wrappers, flex-start columns, clipped advanced bodies, the fixed-height envelope select, and unwrapped envelope/knob rows compound the doubled-text failure. The base candidate stacks labels and selects, places slider endpoint labels below the track inside its box, stacks envelope controls, and uses two knob columns.
- **Focus:** the lead's outward-ring hypothesis is partly confirmed. The full diagnostic run found **12 failing controls across six cases**, all at the **viewport bottom**, not a clipping ancestor. Scrolling exposes a control's box but does not reserve room for its outward outline. All failures remain on settings controls; no diagnosis or fix extends to another product surface. Most rings were 2px with +3px offset (5px outward), with the header at 3px/+2px and the import button sampled at 3px/0px.
- **Focus fix:** within the existing ≤480px settings-disclosure scope, use a 2px outline at −5px offset and remove the outward shadow. Foreground colour handles ordinary and inverted buttons. Focused legacy buttons restrict `transition-property` to colour/opacity, preserving those transitions while applying focus geometry immediately; their inline `transition: all 0.2s ease` otherwise left the import button's immediate measurement at 3px/0px. The paint collector found a transparent computed native-select outline. An explicit `--studio-system-graphite` outline colour was attempted, but **did not resolve the computed transparency**. The exact competing declaration/paint mechanism remains undiagnosed at this stop. The added source comment attributing transparency to Carbon text/currentColor is an unconfirmed hypothesis: these diagnostics establish computed outline colour, not the text colour. That failed rule/comment needs disposition before integration. Do not rely on that rule as a successful colour fix. No control background or text colour changes.

The animation explanation is inferred from the inline transition declaration and immediate computed measurements, then validated by the unchanged geometry test after excluding outline transitions. Two standalone timing probes failed in their locator setup and supplied no animation-timing evidence. The supplemental screenshot setup was corrected to use the import button's existing `.studio-settings-import` class; no application assertion was weakened. The paint collector now composites outline alpha, so transparent paint counts as invisible rather than black.

## Files changed since the original base

| File | Purpose |
| --- | --- |
| `tests/e2e/settings-clipping.spec.ts` | Eight real-audio cases; opens both disclosures and every custom subsection. Measures text/control bounds with 1px tolerance and zero document overflow. Focus diagnostics name controls, outline width/offset, failing viewport or ancestor (tag/class/overflow axes), and overshoot on every side; all failures are collected before asserting. |
| `src/styles/studio.css` | Narrow settings content reflow, followed by the scoped inset focus rules described above. |
| `src/components/drum/DrumPresetSettings.tsx` | Class for playmode layout. |
| `src/components/multisample/MultisamplePresetSettings.tsx` | Classes for select wrappers and control columns. |
| `src/components/common/AudioFormatControls.tsx` | Class for responsive format layout. |
| `src/components/common/AudioProcessingSection.tsx` | Classes for processing panel and heading. |
| `src/components/common/ADSREnvelope.tsx` | Classes for header/preset layout. |
| `src/components/common/FourKnobControl.tsx` | Class for knob row. |
| `docs/landing/N9fix-report.md` | Final report, diagnosis, historical failures and verification receipts. |

## Red / green and unchanged pass condition

The original regression was committed before the first layout fix in `f9bcd22`. On production code at the pinned base it failed **8/8**: [red.log](../../../device-check-630693d/fix-evidence/red.log). The original stop's final regression remained 7 failed / 1 passed: [fix-attempt-2.log](../../../device-check-630693d/fix-evidence/fix-attempt-2.log).

The continuation first changed diagnostics only and committed them as `63aadad`. The pass condition is equivalent to the previous boolean check: `extent = max(0, outlineWidth + outlineOffset)`; every bound and overflow-axis rule retains its original 1px tolerance and document-body exceptions. Collecting the failures until the end replaces stopping at the first one; **any failure still fails the case**. No waits were added to the committed focus assertion.

```text
$ N9FIX_FOCUS_EVIDENCE_DIR=../device-check-630693d/fix-evidence/focus-before npm run test:e2e:production -- tests/e2e/settings-clipping.spec.ts --project=chromium --workers=2
6 failed
2 passed (20.4s)
```

[Full diagnostic output](../../../device-check-630693d/fix-evidence/focus-diagnosis.log) · [diagnosis table receipt](../../../device-check-630693d/fix-evidence/focus-diagnosis-table.txt).

All measured overshoots below are **viewport bottom**; left/right/top are 0px. No ancestor produced a failing bound. All controls are inside the settings disclosures.

| Case | Control | Outline width / offset (px) | Bottom overshoot (px) |
| --- | --- | --- | --- |
| drum Field 16px | bit-depth | 2 / 3 | 5.234375 |
| drum Field 32px | import patch.json | 3 / 0 | 2.84375 |
| drum OP-XY 16px | bit-depth | 2 / 3 | 4.625 |
| drum OP-XY 32px | import patch.json | 3 / 0 | 3.390625 |
| multisample Field 32px | playmode | 2 / 3 | 4.625 |
| multisample Field 32px | Envelopes and filters | 3 / 2 | 5.484375 |
| multisample Field 32px | Envelope preset | 2 / 3 | 4.609375 |
| multisample Field 32px | sample-rate | 2 / 3 | 5.265625 |
| multisample OP-XY 32px | playmode | 2 / 3 | 5.171875 |
| multisample OP-XY 32px | Envelopes and filters | 3 / 2 | 5.03125 |
| multisample OP-XY 32px | Envelope preset | 2 / 3 | 5.15625 |
| multisample OP-XY 32px | sample-rate | 2 / 3 | 4.8125 |

Both multisample 16px cases passed this diagnostic run. Raw per-case JSON and focused captures are under [focus-before](../../../device-check-630693d/fix-evidence/focus-before/).

The initial inset rule passed six cases; import at 32px in both drum appearances remained at 3px/0px: [focus-inset-first.log](../../../device-check-630693d/fix-evidence/focus-inset-first.log). Excluding outline transitions cleared those cases. The paint sweep then exposed transparent native-select rings; its pre-correction measurements are preserved in [focus-transparent-select-diagnosis.json](../../../device-check-630693d/fix-evidence/focus-transparent-select-diagnosis.json). The explicit scheme-aware select ink did not clear the paint check. Eight select captures remain transparent (1:1 contrast after alpha compositing); the other 16 captured controls passed the paint check. The source remains a stopped candidate.

Final production run on the final CSS:

```text
$ N9FIX_FOCUS_EVIDENCE_DIR=../device-check-630693d/fix-evidence/focus-after npm run test:e2e:production -- tests/e2e/settings-clipping.spec.ts --project=chromium --workers=2
8 passed (18.5s)
exit 0
```

[Full final output](../../../device-check-630693d/fix-evidence/focus-final.log). All eight cases pass all geometry phases. Visible paint is a separate failed gate. The full run measures 188 focused controls; this is browser acceptance for the specified matrix, not hardware acceptance.

## Light/dark focus evidence

The final collector completed **24 captures**, checking three focused controls per instrument × both appearances × both schemes at doubled root text. Width/offset checks pass at 2px/−5px for those controls. **Eight native-select outline colours remain `rgba(0, 0, 0, 0)`**, therefore have 1:1 painted contrast against their background. The remaining 16 controls have opaque rings with contrast from 8.5839:1 upward. These are failed-candidate screenshots, not visual approval.

[Final paint JSON](../../../device-check-630693d/fix-evidence/focus-light-dark-after/focus-paint.json) · [full failed paint output](../../../device-check-630693d/fix-evidence/focus-capture-final.log) · [capture script](../../../device-check-630693d/fix-evidence/capture-focus.mjs).

```text
$ node ../device-check-630693d/fix-evidence/capture-focus.mjs
24 captures completed
Expected: []
Received: 8 native-select entries with transparent outline; contrast 1
exit 1
```

The first collector stopped on the initial low-contrast dark select. Diagnostic collection was then expanded to all cases, preserving the final “any failed contrast fails” assertion. After the explicit-colour source correction the same eight selects remained transparent; no third source correction was made. Supplemental locator setup failures were distinguished from these actual paint-acceptance failures.

The raw metadata records active element, `:focus-visible`, computed outline width/offset/colour, opaque background, alpha-composited contrast, and screenshot name. Each screenshot is 390×844 with 32px root text. All images are outside the repo under `device-check-630693d/fix-evidence/`.

| Control | Before (light) | After light | After dark |
| --- | --- | --- | --- |
| Field drum import | [before](../../../device-check-630693d/fix-evidence/focus-before/drum-field-32-7.png) | [light](../../../device-check-630693d/fix-evidence/focus-light-dark-after/light-field-drum-import.png) | [dark](../../../device-check-630693d/fix-evidence/focus-light-dark-after/dark-field-drum-import.png) |
| OP-XY drum import | [before](../../../device-check-630693d/fix-evidence/focus-before/drum-opxy-32-7.png) | [light](../../../device-check-630693d/fix-evidence/focus-light-dark-after/light-opxy-drum-import.png) | [dark](../../../device-check-630693d/fix-evidence/focus-light-dark-after/dark-opxy-drum-import.png) |
| Field multisample playmode | [before](../../../device-check-630693d/fix-evidence/focus-before/multisample-field-32-3.png) | [light](../../../device-check-630693d/fix-evidence/focus-light-dark-after/light-field-multisample-playmode.png) | [dark](../../../device-check-630693d/fix-evidence/focus-light-dark-after/dark-field-multisample-playmode.png) |
| OP-XY multisample playmode | [before](../../../device-check-630693d/fix-evidence/focus-before/multisample-opxy-32-3.png) | [light](../../../device-check-630693d/fix-evidence/focus-light-dark-after/light-opxy-multisample-playmode.png) | [dark](../../../device-check-630693d/fix-evidence/focus-light-dark-after/dark-opxy-multisample-playmode.png) |
| Field multisample Processing | [before](../../../device-check-630693d/fix-evidence/focus-before/multisample-field-32-24.png) | [light](../../../device-check-630693d/fix-evidence/focus-light-dark-after/light-field-multisample-processing.png) | [dark](../../../device-check-630693d/fix-evidence/focus-light-dark-after/dark-field-multisample-processing.png) |
| OP-XY multisample Processing | [before](../../../device-check-630693d/fix-evidence/focus-before/multisample-opxy-32-24.png) | [light](../../../device-check-630693d/fix-evidence/focus-light-dark-after/light-opxy-multisample-processing.png) | [dark](../../../device-check-630693d/fix-evidence/focus-light-dark-after/dark-opxy-multisample-processing.png) |

Original F01/F02 before/after reflow captures remain under [before](../../../device-check-630693d/fix-evidence/before/) and [after](../../../device-check-630693d/fix-evidence/after/); those “after” captures are the lead-accepted clipping base, before this focus continuation. Original device-check close-ups copied to `before/` retain their source names.

## Verification output

Source candidate: `c6f230b` (the subsequent commit updates this report only).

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
Duration 29.68s
exit 0
```

[Full check output](../../../device-check-630693d/fix-evidence/focus-check.log).

```text
$ npm run build
> tsc -b && vite build && npm run verify:pwa
> op-patchstudio@0.16.0 verify:pwa
> node scripts/verify-pwa-build.mjs
Verified 89 unique precache URLs; 10 stable public assets have content revisions; lifecycle v0.16.0-mxm445u3-7accfd7b-f512-4c6f-acd7-6fad7d03cd0b owns its cache identity.
exit 0
```

[Full production build output](../../../device-check-630693d/fix-evidence/focus-build.log), including existing Sass deprecation notices and bundle sizes.

```text
$ npm run test:e2e:production -- tests/e2e/large-text-controls.spec.ts tests/e2e/studio-appearance.spec.ts tests/e2e/studio-light-appearance.spec.ts tests/e2e/toolbar-layout-stability.spec.ts --project=chromium --workers=2
Running 162 tests using 2 workers
162 passed (1.6m)
exit 0
```

[Full companion e2e output](../../../device-check-630693d/fix-evidence/focus-related-e2e.log).

```text
$ npm run test:visual
12 passed (40.3s)
exit 0
$ git diff --name-only 630693d -- tests/visual/studio-visual.spec.ts-snapshots .github
(no output)
```

[Full visual output](../../../device-check-630693d/fix-evidence/focus-visual.log). No snapshots were updated. The new eight-case geometry spec is green as pasted above; the separate paint check remains **red**, so the complete requested focus acceptance is not achieved.

The earlier stopped-work logs (`unit-final-attempt1.log`, `check.log`, `related-e2e.log`, `visual.log`) remain preserved. The original unit timeout was not hidden or fixed by changing a test; the unchanged serial suite passed afterward, and the final continuation reruns are listed here.

## Required next disposition

The integration owner must disposition the stopped candidate before another fix attempt. The remaining task is to identify why the native select's computed outline colour remains transparent despite the explicit focus rule, then prove a visible ring in both schemes without changing the established geometry condition. No merge or full N9 completion is claimed.

## Repository closeout

No snapshot file, `.github/` file, or existing assertion changed; no generated evidence was staged. After committing the stopped candidate/report, the only remaining untracked path is the pre-existing `output/playwright/opxy-light-20260930/` folder. All commits have the required Codex co-author trailer. The final post-report commands and their complete output are saved in [git-state.log](../../../device-check-630693d/fix-evidence/git-state.log):

```text
git log --oneline 630693d..HEAD
git status --porcelain
```
