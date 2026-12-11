# N6 UI correctness

Final implementation: attempt `opps-landing-N6-5`, continuing the review fixes from
attempt 4; review-fix base `180c182`, original N6 base `9fbb34f`. The parent owns the
fresh cold STANDARDS review. Final pushed SHA and Quality job results accompany the
handoff; no changes follow that push.

## AppContext correctness and mutation evidence

All nine exposed provider values have complete useMemo dependencies: state,
dispatch, canUndo, canRedo, historyLimited, beginEdit, endEdit, cancelEdit and
importPresetFile. N5 fields are included through state. Real state changes still
notify the single context's consumers; unchanged exposed values keep identity.
The original parent-rerender result was **2 renders**, reduced to **1** with memo.

`AppContextMemo.test.tsx` now isolates each memoisation claim so an earlier failing
assertion cannot hide a later one. Removing only useMemo produced:

| Independent test | Without memo |
| --- | --- |
| `memoises a parent rerender with unchanged exposed values` | FAIL: 2 instead of 1 |
| `memoises a no-op state dispatch that still creates a history wrapper` | FAIL: 2 instead of 1 |
| `memoises BEGIN_EDIT with unchanged exposed values` | FAIL: 2 instead of 1 |
| `memoises END_EDIT with unchanged exposed values` | FAIL: 3 instead of pre-END count 2 |

The other four tests passed without memo, correctly: `does not notify consumers
when Undo returns the identical history`, `publishes state and every history flag
while keeping all callbacks stable`, `publishes N5 zone inclusion, root changes,
float and native-rate metadata updates`, and `publishes N5 async preset-import
pending and completion state through the stable callback`. Their names and suite
identify reducer/update contracts, rather than claiming to prove memoisation.
Mutation result: **4 failed / 4 passed**, intentionally. The exact production source
was restored; the real context suite passes **8/8**. N5 state changes and Undo reach
consumers at counts **2, 3, 4**; async pending/completion reach counts **2 and 3**.

## Review fixes

- **S1:** touch-action is `none` on pad buttons only. Root, bank tabs, header and
  gaps retain their default. Deliberate trade-off: no page scroll or pinch starts
  on a pad, which is an immediate pointerdown instrument surface. Non-pad areas
  allow page gestures. Unit and real-browser computed-style checks cover placement.
- **S2:** per-pointer activation and held-press maps replace the shared 500ms ref.
  Compatibility clicks consume the matching pad's unconsumed activation with no
  timeout. Cancellation/unexpected capture loss removes only its pointer's entry
  and held state. Ordinary implicit capture loss after pointerup preserves the
  pending click guard. Non-primary buttons are ignored. Keyboard/assistive clicks
  without a preceding pointerdown still activate once. Pointercancel already
  existed before N6; this extends and isolates handling across mouse, touch and pen.
- **S3:** the keyboard is lifted from the prepare-only block to the drum workspace
  root, so its sticky containing block includes Advanced settings. A hidden prop
  preserves phase visibility. All 12 approved unpinned visual baselines are unchanged.
- **S4 rejected on evidence:** no toolbar code or test change. The pinned keyboard
  at `top: 10px` overlaps nothing sticky, because the studio toolbar is static.
- **N2/N3:** window and document addEventListener spies are restored in afterEach;
  both stale comments are corrected. The listener test covers scroll listeners
  installed by the isolated keyboard components, not the whole application.
- **N4:** new N6 tests use explicit guards instead of non-null/definite-assignment
  assertions. useAppContext requires importPresetFile, matching its provider value.
- **N5:** the pin test starts with aria-pressed false and clicks deterministically.
  Each scroll iteration presses a different loaded pad, checks it was not selected,
  then verifies selection, release state and exactly one new sample-play event.

`DrumKeyboardPointer.test.tsx` covers cancelled mouse/touch/pen presses and reuse,
pad-only touch-action, 1.5-second touch/pen holds under a fake clock, two pointers,
cancel/lost-capture isolation, normal capture-loss/click ordering, non-primary
buttons, Enter/Space, assistive clicks and persistent sticky pinning without scroll
listeners. Test-first result: **8 failed / 8 passed**; final pointer suite **16/16**.
Focused context + pointer + existing keyboard tests: **53/53 passed**.

## Workspace boundary and mobile evidence

`pinned drum keyboard stays visible and plays through the last Advanced settings
control` checks three measured scroll targets (within **2px**), including the fully
visible Dismiss guide button at the end of Advanced settings. At each target the
keyboard remains at **top 10px**, its pad passes a viewport/hit test, and a real tap
or click selects and plays the next pad. It runs five times on each mobile profile.

The footer is deliberately outside the pin contract. On the measured 390x844
layout the footer is **428px** high and the keyboard **321px** high; at document
bottom the remaining workspace cannot contain the keyboard at 10px. The owner
explicitly narrowed the earlier document-bottom requirement to the last Advanced
settings control. Old target: document scrollHeight bottom; new target: last
Advanced-settings control fully in view. The top, hit-test, playback and measured
scroll assertions remain. The keyboard may scroll away as the footer enters view;
no fixed positioning, placeholder or IntersectionObserver was introduced.

An intentional pre-fix S3 test observed **top -1221px**, proving the prepare-only
boundary failure. An earlier broader document-bottom run after lifting produced
**10 failed / 5 passed / 5 skipped**; its evidence is preserved, and that scenario
was superseded by the owner's explicit footer-boundary disposition.

`a real touch swipe over the bank-tab gap scrolls the page` sends trusted Chromium
CDP Input.dispatchTouchEvent gestures and proves scrollY changes. Its WebKit skip
explicitly names the API limit. Mobile Safari instead checks computed touch-action
on root, bank tabs/buttons, tray, rows and gaps (not none), and on pads (none), plus
all pin/play checks. This division and its skip were explicitly approved.

Native WebKit/iOS swipe behaviour is **unverified**. Playwright Mobile Safari is
WebKit emulation, **not iOS**; the owner's physical device check covers real iOS.
[Playwright Touchscreen](https://playwright.dev/docs/api/class-touchscreen) is tap-only;
[CDP sessions](https://playwright.dev/docs/api/class-browsercontext#browser-context-new-cdp-session)
are Chromium-only. Context7 and installed types confirmed these API limits.

## Existing-test fixture completion audit

Against `180c182`, each listed pre-N6 test file changes only by adding
`importPresetFile: vi.fn(async () => {})`. Removing that exact field addition
reproduces each original file byte-for-byte. No expectation, locator, timeout,
other mock behaviour or type-hiding cast changed.

| Existing file | Addition |
| --- | --- |
| `src/test/components/DrumSettingsLegacyControls.test.tsx` | required callback mock |
| `src/test/components/MultisampleFocusWorkspace.test.tsx` | required callback mock |
| `src/test/components/MultisampleRootConflict.test.tsx` | required callback in four mocks |
| `src/test/components/MultisampleTableLegacyRows.test.tsx` | required callback mock |
| `src/test/components/UXEditing.test.tsx` | required callback mock |
| `src/test/hooks/useFileUpload.test.ts` | required callback mock |
| `src/test/hooks/usePatchGeneration.test.ts` | callback in defaultMockState and no-samples mock; spread fixture inherits it |

The original `DrumKeyboard.test.tsx` and `presetImportApplication.test.tsx` are
byte-identical to `180c182`. No pre-N6 assertion was changed, deleted, skipped or
weakened. The only new skip is the owner-approved native WebKit swipe limitation.

## Verification

| Command | Result |
| --- | --- |
| `npm run check` | Exit 0; **159 files / 1,647 tests passed**; typecheck, lint, build and PWA verification passed |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` | Exit 0; **408 passed / 6 existing skips / 0 failed / 0 flaky**, 2.2m |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/drum-keyboard-pin.spec.ts --project="Mobile Chrome" --project="Mobile Safari" --repeat-each=5` | Exit 0; **15 passed / 5 approved skips / 0 failed / 0 flaky**, 10.2s. Chrome: 10 passed; Safari: 5 passed, 5 native-swipe skips |
| `npx playwright test --config=playwright.visual.config.ts --project=chromium --update-snapshots=none` | Exit 0; **12 passed**, 38.4s; all **12 baseline PNG hashes unchanged** |

The earlier fixture-completion type failures are resolved without changing existing
assertions or casts. The final local gate is repeated after the report commit.
GRAPH, STATUS, workflow files and packages are unchanged. All **62 output files**
were backed up, restored after e2e and verified byte-for-byte. No output is staged.
The new keyboard spec remains absent from Quality's explicit browser-regressions
list; the lead owns taking that inclusion gap to the owner. No workflow edit,
upstream/main action, additional delegate or hardware acceptance is claimed.
