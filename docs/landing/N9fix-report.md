# N9 settings reflow — NOT ACCEPTED; stopped at attempt limit

Base: `630693df1c5eadde64e93434436074208268d175`, branch `harness/studio-landing`.

The requested complete fix is **not achieved**. The second fix attempt still fails the added focus-outline invariant. Per the supplied stop condition, implementation stopped immediately; no third fix attempt, assertion weakening, baseline update, behavior/copy change, or `.github/` edit was made. The implementation is a reviewable partial candidate, not an accepted fix. Independent review and integration belong to the dispatching owner; this worker started no children and did not push.

## Findings and root causes

- **F01, audio output/processing:** the disclosure's `overflow: hidden` conceals descendants that exceed its narrow content box. Nested rem padding further reduces the available width when the root font doubles. `AudioFormatControls` defaults its `isMobile` prop to false, and the audio processing caller does not supply it: its three format fields consequently retain a row inside the narrow panel. Carbon select padding scales with rem and can consume almost the entire select width. Processing and zero-crossing buttons and the heading previously had insufficient wrapping room.
- **F02, preset/performance and envelope:** drum playmode uses a fixed `100px 1fr` label/control row. The shared global slider rules impose minimum track widths, and Carbon's track plus endpoint labels and gaps exceed the nested content width even at normal text. Multisample controls retain limited select wrappers, flex-start columns and clipped advanced bodies. The envelope header, preset/select/randomize row and four-knob row do not reflow for the nested width; the select also has a fixed 36px height at doubled text. Hidden panel/section ancestors conceal the excess.
- **Remaining acceptance failure:** seven final cases fail the focus-outline geometry assertion after passing text/control clipping and document-width assertions. Exact failing controls are below. These assertions measure the outline against clipping ancestors and the viewport after scrolling/focusing. The precise remaining ancestor/viewport mechanism has not been independently diagnosed; the stop condition prevents another implementation attempt. Do not treat the partial text-reflow result as full keyboard acceptance.

## Changes

| File | Change |
| --- | --- |
| `tests/e2e/settings-clipping.spec.ts` | Eight cases: drum/multisample × Field/OP-XY × 16px/32px at 390×844. Loads real audio, opens both disclosures and every custom subsection, measures visible direct text ranges and controls against all clipping ancestors and viewport with 1px tolerance, checks selected text and zero document overflow, then checks focused outline bounds. Optional screenshot directory comes from an environment variable. |
| `src/styles/studio.css` | Reflow scoped to disclosure contents below 480px: smaller nested padding; label/control stacking; full-width selects; wrapping buttons/headings; slider track above its two endpoint labels; stacked envelope controls and two-column knobs. Settings panels stop concealing overflow while the reflow checks require their descendants to fit. Disclosure summary focus is inset. |
| `src/components/drum/DrumPresetSettings.tsx` | Class for the playmode layout. |
| `src/components/multisample/MultisamplePresetSettings.tsx` | Classes for select wrappers and stacked control columns. |
| `src/components/common/AudioFormatControls.tsx` | Class for responsive format-field layout. |
| `src/components/common/AudioProcessingSection.tsx` | Classes for the processing panel and heading. |
| `src/components/common/ADSREnvelope.tsx` | Classes for header and preset layout. |
| `src/components/common/FourKnobControl.tsx` | Class for the knob row. |
| `docs/landing/N9fix-report.md` | This stopped-work handoff and evidence. |

No existing test assertions changed. The new test's later setup adjustment dismisses the production offline notice and positions screenshots more usefully; its assertions are unchanged from the red commit. No visual snapshot file changed. No files outside the assigned worktree were edited except the expressly requested external `fix-evidence/` artifacts. Vault navigation was read; no matching OP Patch Studio page existed, and the worker did not create or edit vault pages outside the assigned scope.

## Red / partial-green evidence

The regression was committed first: `f9bcd22` (`test: expose mobile settings clipping across instruments and appearances`).

```text
$ npm run build
exit 0; production build of the pinned base
$ N9FIX_EVIDENCE_DIR=../device-check-630693d/fix-evidence/before npm run test:e2e:production -- tests/e2e/settings-clipping.spec.ts --project=chromium --workers=2
8 failed
```

The base failures include normal-text slider endpoints and the doubled-text playmode, envelope, audio labels and buttons. Full output: [red.log](../../../device-check-630693d/fix-evidence/red.log), [base build](../../../device-check-630693d/fix-evidence/base-build.log).

First candidate: [fix-attempt-1.log](../../../device-check-630693d/fix-evidence/fix-attempt-1.log), 8 failed, reduced to format/select text fit and a few format-field boxes. This exposed the unpassed mobile format layout and Carbon select padding.

Second candidate: [fix-attempt-2.log](../../../device-check-630693d/fix-evidence/fix-attempt-2.log):

```text
7 failed
1 passed (21.0s)
```

| Instrument | Appearance | Root font | Text/control bounds; document scroll | Full case / first remaining failure |
| --- | --- | --- | --- | --- |
| drum | Field | 16px | PASS; 0px | FAIL: Processing focus outline |
| drum | Field | 32px | PASS; 0px | FAIL: import patch.json focus outline |
| drum | OP-XY | 16px | PASS; 0px | FAIL: Processing focus outline |
| drum | OP-XY | 32px | PASS; 0px | FAIL: import patch.json focus outline |
| multisample | Field | 16px | PASS; 0px | FAIL: an unlabeled control's focus outline (empty diagnostic identifier; needs localization) |
| multisample | Field | 32px | PASS; 0px | FAIL: playmode focus outline |
| multisample | OP-XY | 16px | PASS; 0px | PASS |
| multisample | OP-XY | 32px | PASS; 0px | FAIL: playmode focus outline |

“PASS” in the bounds column is established because each case proceeds past both bounds assertions to the later focus phase. It does not imply every focus target was tested after that case's first failure.

## Required verification

Source candidate commit: `24900ed8e2379d560d767d0f71d6dedd02d363b4`. These checks cover that source; subsequent changes are report-only. The candidate remains NOT ACCEPTED regardless of unrelated passing gates.

### Typecheck, lint and unit suite

The final unchanged serial rerun passed, recorded in [check.log](../../../device-check-630693d/fix-evidence/check.log):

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
Duration 20.34s
exit 0
```

The earlier first-candidate run passed all 171 files / 1,834 tests ([unit.log](../../../device-check-630693d/fix-evidence/unit.log)). The first final-source run, concurrent with browser/build work, passed typecheck and lint but timed out once in the existing ESLint policy test; its result is preserved in [unit-final-attempt1.log](../../../device-check-630693d/fix-evidence/unit-final-attempt1.log):

```text
FAIL src/test/utils/noConsoleScope.test.ts > no-console policy > rejects ordinary logging in src/example.ts
Error: Test timed out in 5000ms.
Test Files  1 failed | 170 passed (171)
Tests  1 failed | 1833 passed (1834)
Duration 31.93s
exit 1
```

No test or timeout was edited. Contention is a possible explanation for the timeout, not a proven cause.

### Production build

```text
$ npm run build
> tsc -b && vite build && npm run verify:pwa
files generated
  dist/sw.js
  dist/workbox-a4e4e354.js
> op-patchstudio@0.16.0 verify:pwa
> node scripts/verify-pwa-build.mjs
Verified 89 unique precache URLs; 10 stable public assets have content revisions; lifecycle v0.16.0-mxm3klfg-048912cb-6b7b-4312-96e9-3b1ea34a429e owns its cache identity.
exit 0
```

Full output, including existing Sass deprecation notices and bundle sizes: [build.log](../../../device-check-630693d/fix-evidence/build.log).

### Production Chromium companion specs

```text
$ npm run test:e2e:production -- tests/e2e/large-text-controls.spec.ts tests/e2e/studio-appearance.spec.ts tests/e2e/studio-light-appearance.spec.ts tests/e2e/toolbar-layout-stability.spec.ts --project=chromium --workers=2
Running 162 tests using 2 workers
162 passed (1.6m)
exit 0
```

Full output: [related-e2e.log](../../../device-check-630693d/fix-evidence/related-e2e.log). The new spec was run separately with the same production Chromium project and remains **7 failed / 1 passed**, as shown above.

### Unchanged visual baselines

```text
$ npm run test:visual
12 passed (46.6s)
exit 0
$ git diff --name-only 630693d -- tests/visual/studio-visual.spec.ts-snapshots .github
(no output)
```

Full output: [visual.log](../../../device-check-630693d/fix-evidence/visual.log). All 12 existing images passed without an update. The reviewed launch and closed drum surfaces remain within their existing pixel tolerance; no snapshot files or assertions changed.

### Repository closeout

Final `git status --porcelain` and `git log --oneline 630693d..HEAD`, captured after the report commit, are saved in [git-state.log](../../../device-check-630693d/fix-evidence/git-state.log). The existing untracked `output/playwright/opxy-light-20260930/` folder was never staged. Every commit has the required Codex co-author trailer. No push was run.

## Before / after screenshots

All screenshots are external, under `device-check-630693d/fix-evidence/`; none are staged in this repository. `before/` contains the base regression captures plus copies of the original device-check close-ups. Those original close-ups are preferable where the base regression capture contains the offline notice. `after/` contains the second candidate's 16 disclosure captures and four multisample envelope captures. They are partial-candidate evidence, not approval.

| Finding | Before | Partial candidate after |
| --- | --- | --- |
| F02, drum normal text | [base preset](../../../device-check-630693d/fix-evidence/before/sweep-closeup-opxy-drum-100-preset.png) | [OP-XY preset 16px](../../../device-check-630693d/fix-evidence/after/drum-opxy-16-0.png) |
| F02, drum doubled text | [base preset](../../../device-check-630693d/fix-evidence/before/sweep-closeup-opxy-drum-200-preset.png) | [OP-XY preset 32px](../../../device-check-630693d/fix-evidence/after/drum-opxy-32-0.png) |
| F01, drum doubled text OP-XY | [base audio](../../../device-check-630693d/fix-evidence/before/sweep-closeup-opxy-drum-200-audio.png) | [OP-XY audio 32px](../../../device-check-630693d/fix-evidence/after/drum-opxy-32-1.png) |
| F01, drum doubled text Field | [base audio](../../../device-check-630693d/fix-evidence/before/sweep-closeup-field-drum-200-audio.png) | [Field audio 32px](../../../device-check-630693d/fix-evidence/after/drum-field-32-1.png) |
| F02, multisample doubled text OP-XY | [base envelopes](../../../device-check-630693d/fix-evidence/before/sweep-closeup-opxy-multisample-200-envelopes.png) | [OP-XY envelope 32px](../../../device-check-630693d/fix-evidence/after/multisample-opxy-32-envelope.png) |
| F02, multisample doubled text Field | [base envelopes](../../../device-check-630693d/fix-evidence/before/sweep-closeup-field-multisample-200-envelopes.png) | [Field envelope 32px](../../../device-check-630693d/fix-evidence/after/multisample-field-32-envelope.png) |

Next responsible action: the integration owner must disposition the stopped candidate and authorize any further focus-boundary diagnosis/fix cycle. Do not merge or call N9 complete from this handoff.
