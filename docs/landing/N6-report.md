# N6 UI correctness

Current implementation: attempt `opps-landing-N6-6`, delta-only round 3 based on
`23d0fe3`. Current results are in the round-3 section below. Earlier round-2
implementation/evidence (attempt 5, base `180c182`, original N6 base `9fbb34f`)
remain recorded here as history. The parent owns the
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

At the round-2 candidate, `DrumKeyboard.test.tsx` and
`presetImportApplication.test.tsx` were byte-identical to `180c182`. The separately
approved round-3 pointer-field completions are listed below. No pre-N6 assertion was changed, deleted, skipped or
weakened. The only new skip is the owner-approved native WebKit swipe limitation.

## Round-2 verification — historical candidate 23d0fe3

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


## Round 3 — delta based on 23d0fe3

**S1:** one stable resetPointers helper clears both maps and pressedKeys on blur,
bank-tab changes, isMobile changes and hidden changes. The existing hidden prop
is forwarded to DrumKeyboard for that effect. Pointerdown releases its previous
key before reusing an ID. Window pointerup/pointercancel fallbacks clear off-pad
holds/guards; normal pad releases retain their pending compatibility-click guard.
Listeners are installed and removed symmetrically and covered under StrictMode.
Maps now initialise lazily in a ref, and production uses strict primary-button
checks without the dead nullish button fallback. No audio behaviour changes.

New unit regressions cover bank/off-pad release, another pointer tapping the same
pad, pen leave/up off-pad, both global release events, pointerId reuse, both
breakpoint directions, hidden transitions and StrictMode listener balance.
Test-first result: **10 failed / 16 passed**; final pointer suite **26/26**;
focused context/pointer/existing keyboard result **63/63**.

**S2:** `pinned drum keyboard hides in Try and Export and returns pinned in Prepare`
retains one region in the DOM and asserts toBeHidden in both non-prepare phases,
then visible, aria-pressed true, sticky and top 10px after returning. It passed
five times per mobile profile. The return scroll uses the recorded pre-pin origin,
not the potentially clamped sticky rectangle. The existing pin/play e2e now waits
**350ms** after its loop and asserts the exact final play count again.

**Approved fixture adaptations (expectations/event types/other values unchanged):**
jsdom has no PointerEvent constructor, so these legacy Event fixtures lacked
button and pointerId. Both existing fixtures in DrumKeyboard.test.tsx now carry
only those two missing primary-pointer fields. createEvent is imported solely to
attach them before Testing Library fires its existing fallback Event.

| Existing fixture | Old | New |
| --- | --- | --- |
| Focused-pad press/release | `new Event('pointerdown', { bubbles: true })` and `new Event('pointerup', { bubbles: true })`; explicit pointerType mouse; button/pointerId absent | Same Event types/options and pointerType; add `Object.defineProperties(event, { button: { value: 0 }, pointerId: { value: 1 } })` to each |
| Direct-click/pointer-click de-dup | `fireEvent.pointerDown(pad, { pointerType: 'mouse' })` | `const pointerDown = createEvent.pointerDown(pad, { pointerType: 'mouse' }); Object.defineProperties(pointerDown, { button: { value: 0 }, pointerId: { value: 1 } }); fireEvent(pad, pointerDown)` |

A direct jsdom probe confirmed constructor Event and type pointerdown are identical
before/after the second adaptation; only button 0 and pointerId 1 are added. Reversing
only those additions and the equivalent event-creation helper/import reproduces
the prior test file byte-for-byte. Every expectation, locator and timeout is intact.
Only the node's new style assertion normalises jsdom's missing touchAction property:
`expect(group.style.touchAction ?? '').toBe('')`, as explicitly approved.

**Phase-test procedure:** locator auto-scrolling could centre a phase control under
the pinned keyboard. The test now scrolls it below the keyboard, waits for scrollY
to reach that position and two animation frames, then requires elementFromPoint at
the centre to hit the actual button before a native touch/mouse tap. No forced click,
keyboard bypass, product/layout change or timeout increase is used.

The allowlisted notice is `aside.studio-pwa-notice[role="status"]`: offline-ready
uses Got it, while update/blocked uses Later. Service-worker onOfflineReady,
onNeedRefresh and message callbacks are asynchronous and can announce a notice
between phase steps. Only a measured centre hit inside this exact notice allows
its own visible Got it/Later control to be hit-tested and natively tapped; the test
then remeasures and keeps the exact phase-button hit assertion. A keyboard or other
blocker fails. At most two observed notices are acknowledged; there is no arbitrary
obstruction dismissal. The owner approved this procedure and counter resets.

Trial evidence is preserved: three **10 failed / 15 passed / 5 skipped** runs,
then two **1 failed / 24 passed / 5 skipped** runs while refining navigation,
notice handling and settled-scroll input. These are not passing evidence. The final
traced mobile run below passed without retries; no assertion was weakened.

| Round-3 command | Fresh result |
| --- | --- |
| `npm run check` | Exit 0; **159 files / 1,657 tests passed**; typecheck, lint, build and PWA verification passed; repeated on final report commit |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` | Exit 0; **409 passed / 6 existing skips / 0 failed / 0 flaky**, 2.4m |
| Keyboard spec, both mobile projects, `--repeat-each=5 --trace=on` | Exit 0; **25 passed / 5 approved native-WebKit-swipe skips / 0 failed / 0 flaky**, 19.7s; Chrome 15 passed, Safari 10 passed plus 5 skips |
| `npx playwright test --config=playwright.visual.config.ts --project=chromium --update-snapshots=none` | Exit 0; **12 passed**, 38.5s; **12 baseline PNG hashes unchanged** |

All **62 output files** are restored and hash-verified. This delta touches only
DrumKeyboard.tsx, DrumKeyboardContainer.tsx, the two keyboard unit files, the keyboard
e2e and this report. Other r2 owner-list items, workflow inclusion and native iOS
swipe acceptance remain deferred as already recorded. No baseline, workflow,
package, GRAPH, STATUS or main/upstream change is made. The final pushed SHA and
Quality job statuses accompany the handoff for the parent's delta-only review.
