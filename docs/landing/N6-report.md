# N6 UI correctness — attempt 4 handoff

Attempt: `opps-landing-N6-4`, based on `180c182`. **STOPPED under the two-failure
verification rule; not accepted and not pushed.**

## Current changes and evidence

- S1: touch-action is now on pad buttons only; root/tabs/gaps retain their default.
  Trade-off: neither page scrolling nor pinch zoom starts on a pad. Native gestures
  can start on the surrounding non-pad surface.
- S2: per-pointer activation and held-press maps replace the shared 500ms guard.
  Cancellation and unexpected capture loss clear only that pointer; normal capture
  loss after pointerup preserves its pending compatibility-click guard. Non-primary
  buttons are ignored. Keyboard/assistive clicks continue to activate.
- Pointercancel already existed before N6; this work extends pointer handling across
  mouse/touch/pen and isolates each pointer's cleanup.
- Pointer tests first reproduced **8 failed / 8 passed**. Focused restored-source run:
  **53 passed** across context, pointer and existing keyboard tests.
- N1 mutation: removing provider useMemo made each of the four independently named
  memoisation tests fail: parent render, no-op dispatch creating a history wrapper,
  BEGIN_EDIT, END_EDIT. The four correctly named update/reducer-identity tests
  survived. Exact production source was restored. Mutation result: **4 failed /
  4 passed**, intentionally.
- N2: spies on both window and document addEventListener are restored in afterEach.
  The check covers scroll listeners installed by these isolated keyboard components,
  not all listeners in the full application.
- N3: both stale source comments were corrected.
- N4: new N6 tests no longer use non-null/definite-assignment assertions.
  useAppContext now requires importPresetFile, matching its actual provider value.
  Typed context mocks are being completed without casts or assertion changes.
- Existing keyboard assertions are unchanged. Mouse pointer fixtures now supply a
  primary button and pointer identity; pointer-following click fixtures have detail 1,
  distinct from assistive clicks with detail 0.
- S3 restructuring and stronger e2e, and N5 e2e refinements, are still pending.
- S4 rejected on live evidence: no toolbar code/test change is made. The pinned
  keyboard at `top: 10px` overlaps nothing sticky, because the studio toolbar is static.

## Stop and exact continuation

Making importPresetFile required exposed missing fields in typed context mocks.
The first typecheck failed for that reason; the second still fails for the same
reason at `src/test/hooks/usePatchGeneration.test.ts:132`. The missed shape is the
named `defaultMockState` fixture, not a direct mockReturnValue object literal.
The brief requires a stop after two same-reason verification failures.

Required next edit, not applied:

```tsx
// In defaultMockState, alongside dispatch: mockDispatch
importPresetFile: vi.fn(async () => {}),
```

No pre-N6 assertion was changed, deleted, skipped or weakened. G-local, full
Chromium, mobile repetitions, macOS visual and CI have not run on attempt 4.
Only the new test-first commit `39853c0` exists so far; production and fixture
updates remain uncommitted for continuation. No output or baseline files changed.

## Approved mobile coverage for continuation

A separate trusted CDP swipe test will run on Chromium, with an explicit WebKit
skip naming the API limitation. Both mobile profiles retain bottom-of-page pin,
visibility and playback repetitions. Mobile Safari also checks computed touch-action
on root, bank tabs and gaps (not none), and on pads (none). This division and the
explicit skip were approved by the owner. Native WebKit/iOS swipe behaviour remains
unverified. Playwright Mobile Safari is WebKit emulation, not iOS; the owner's
physical device check covers real iOS.

API evidence: [Playwright Touchscreen](https://playwright.dev/docs/api/class-touchscreen)
exposes tap only; [CDP sessions](https://playwright.dev/docs/api/class-browsercontext#browser-context-new-cdp-session)
are Chromium-only. Context7 lookup succeeded and the installed types confirm both.

## Earlier candidate 180c182 — historical evidence

Attempt: `opps-landing-N6-2` (continues `opps-landing-N6-1`). Base: `9fbb34f`.
The earlier candidate completed local verification and Quality run 48715295662.
Those results do not verify the current uncommitted source.

## Provider identity and update correctness

`AppContextProvider` memoises all nine exposed values with all nine dependencies:
state, dispatch, canUndo, canRedo, historyLimited, beginEdit, endEdit, cancelEdit and
importPresetFile. N5 fields are inside state, including zone inclusion, float and
native-rate metadata and pending preset import. No context splitting was needed:
unchanged exposed values preserve identity; real state changes notify consumers.

`AppContextMemo.test.tsx` proves:

- `does not render consumers for parent rerenders, no-op dispatches or history-only grouping`:
  before memoisation a parent rerender increased consumer renders from **1 to 2**;
  afterward the count stays **1** across the parent rerender, no-op Undo and
  unchanged BEGIN_EDIT/END_EDIT dispatches.
- `publishes state and every history flag while keeping all callbacks stable`:
  state, Undo/Redo availability and historyLimited update; dispatch, all three
  edit callbacks and importPresetFile retain identity.
- `publishes N5 zone inclusion, root changes, float and native-rate metadata updates`:
  restore, edit and Undo each reach the consumer, with render counts **2, 3, 4**.
- `publishes N5 async preset-import pending and completion state through the stable callback`:
  pending and completion state reach consumers at render counts **2 and 3**.

Test-first evidence: `9203e5e`, **1 failed / 3 passed**, followed by memoisation
in `7bd9652` and **4/4 passed**.

## Keyboard correctness

`DrumKeyboardContainer` now uses native sticky positioning when pinned. The window
scroll listener, fixed positioning, dynamic geometry and placeholder are removed.
Pin persistence and the unpinned layout are retained. `DrumKeyboard` sets
`touch-action: none` on the pad area and handles mouse, touch and pen press/release;
pointercancel clears the held visual state and permits the next press. Preview
audio is one-shot here; this component has no held-note audio lifecycle.

`DrumKeyboardPointer.test.tsx` proves cancellation/reuse for each pointer type,
touch-action, sticky pin/unpin, cookie persistence and absence of a scroll listener.
The new e2e `pinned drum keyboard stays visible and plays after scrolling` loads
a kit, scrolls twice, checks viewport and hit-test geometry, presses a pad and
verifies selection and the sample-play event. The real browser also checks computed
touch-action. Test-first commit `d29af42`: **4 failed / 1 passed**; keyboard fix
`07050ca`; focused integrated result: **38/38 passed**.

## Approved correction

In `3dae2a0`, the lead-approved correction changes only this node's new unit
assertion from `expect(group).toHaveStyle({ touchAction: 'none' })` to
`expect(group.style.touchAction).toBe('none')`: jsdom does not compute touch-action.
The real-browser computed-style assertion remains. The new RESTORE_SESSION fixture
now supplies each drum sample's required originalIndex using the real payload type,
without a cast. No pre-N6 assertion was changed, deleted, skipped or weakened.

## Verification

| Command | Result |
| --- | --- |
| `npm run check` | Exit 0: **159 files / 1,632 unit tests passed**; typecheck, lint, build and PWA verification passed |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` | Exit 0: **407 passed / 6 existing skips / 0 failed / 0 flaky**, 2.3m |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/drum-keyboard-pin.spec.ts --project="Mobile Chrome" --project="Mobile Safari" --repeat-each=5` | Exit 0: **10 passed**, five per profile; 0 failed/flaky |
| `npx playwright test --config=playwright.visual.config.ts --project=chromium --update-snapshots=none` | Exit 0: **12 passed**, 38.3s; all **12 baseline PNG hashes unchanged** |

The first full Chromium run was **406 passed / 6 skipped / 1 failed** (2.4m): the
unchanged toolbar case `drum: editor 700px 200%: actions stay fixed across real save states`
timed out waiting for Retry save to become stable in scrollIntoViewIfNeeded. The
same case passed unchanged in isolation with tracing (**1 passed**, 1.6s), then the
full original command passed without source/assertion/timeout/retry/worker changes.
The cause of the first timeout remains unestablished; the failure evidence is
preserved locally. An initial diagnostic grep selected no tests because it was
anchored to the case name instead of Playwright's composite title; it was corrected.

## Boundaries and remaining integration work

The new keyboard spec is absent from Quality's explicit browser-regressions list;
the lead has taken workflow inclusion to the owner. The workflow was not edited.
GRAPH, STATUS, packages and baseline PNGs are unchanged. All **62 output files**
were backed up before e2e, restored afterward and verified byte-for-byte; none are
staged. No upstream/main actions or additional delegates were used. Vault navigation
updates remain with the parent because this brief restricts writes to the assigned
worktree. No hardware acceptance is claimed.
