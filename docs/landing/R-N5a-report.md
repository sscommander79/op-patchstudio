# R-N5a — reproduction stop, no repair claimed

## Outcome and authority

**STOP: the reported one-step keyboard/Undo failure was not reproduced locally,
and its exact mechanism is not established.** The brief explicitly requires a
report rather than an improvised fix in this situation. No production code or
existing assertion was changed. No red-test or fix commit was fabricated.

Investigated source: `194a88adb55edbd3c2420d16c7f0e6ffc22f4758`, branch
`harness/studio-landing`, in the assigned `op-patchstudio-landing` worktree.
Local environment: macOS arm64, Node v24.15.0, npm 11.12.1, Playwright 1.63.0,
Vitest 4.1.6. CI uses Linux and Node 22. All local browser attempts had zero
retries; no timeout or retry configuration was changed.

## Source investigation

- `src/components/multisample/MultisamplePresetSettings.tsx:86` creates a separate
  gesture token per scalar slider. The velocity and volume callbacks are at
  lines 763 and 798; keyup, blur and release end the gesture.
- `src/hooks/useProjectEditGesture.ts:9` begins the edit on arrow-key capture.
  Lines 14–18 make repeated end calls no-ops at the hook boundary. There is no
  timer or debounce in this hook.
- Multisample has a second local settings copy. Its passive synchronization is
  at `MultisamplePresetSettings.tsx:140`. `updateSetting` at line 178 dispatches
  a complete 13-action settings batch **inside a functional state updater**
  (lines 182–209), including fields other than the one edited. This is the main
  remaining candidate for stale/replayed writes; it is **not a proven cause**
  of this CI failure.
- Drum uses the same gesture hook, but its scalar handlers dispatch only the
  changed field directly, for example
  `src/components/drum/DrumPresetSettings.tsx:35` and line 47. It has no matching
  local settings mirror or full-settings batch on a scalar change.
- The installed Carbon Slider calls `onChange` when its internal value changes,
  including controlled prop synchronization:
  `node_modules/@carbon/react/es/components/Slider/Slider.js:773`. The prop-to-state
  synchronization follows at line 796. Keyboard stepping is synchronous state
  work in `onKeyDown` at line 260, not a keyboard debounce.
- `src/context/AppContext.tsx:2161` applies actions through one React reducer;
  the stable callbacks at lines 2167–2178 dispatch the gesture actions.
  `src/utils/projectHistory.ts:143` settles an active group before Undo and
  applies the last snapshot. Line 163 ignores semantically unchanged projects;
  line 165 groups changes while an edit is active. No asynchronous Undo queue
  or coalescer was found. The toolbar dispatches Undo directly at
  `src/components/common/ProjectToolbar.tsx:271`.

None of hypotheses (a), (b), (c), or (d) has been proved. Passing isolated runs
does not establish that the app is correct in CI, so this is not classified as
a test-side race.

## Reproduction evidence and rates

The original `settings-control-audit.spec.ts` was unchanged throughout.

| Unchanged-app attempt | Result | Multisample failure rate |
| --- | --- | --- |
| Development server, keyboard audit, 30 repeats, Mobile Chrome, 2 workers | 60 passed in 1.0 min: 30 drum + 30 multisample | 0/30 (0%) |
| Fresh production build, same keyboard audit and repeat count | 60 passed in 48.5 s: 30 drum + 30 multisample | 0/30 (0%) |
| Production, multisample keyboard audit, 30 repeats, 1 worker, CDP CPU throttle 8× | 30 passed in 3.9 min | 0/30 (0%) |

Thus **90/90 multisample attempts passed locally**, across these three different
conditions. This is not a statistical assurance of a zero failure rate.
**After-fix rate: not applicable; no fix exists.**

Commands (logs are local, ephemeral evidence):

```sh
npx playwright test tests/e2e/settings-control-audit.spec.ts --project="Mobile Chrome" -g "keyboard change and undo" --repeat-each=30 --workers=2
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/settings-control-audit.spec.ts --project="Mobile Chrome" -g "keyboard change and undo" --repeat-each=30 --workers=2
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/r-n5a-probe.spec.ts --project="Mobile Chrome" -g "multisample: every visible preset slider" --repeat-each=30 --workers=1
```

The temporary throttle spec imported the existing settings audit and added only
this `beforeEach`, preserving its assertions:

```ts
test.beforeEach(async ({ page, context }) => {
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 8 });
});
```

Logs: `/tmp/r-n5a-before-mobile.log`,
`/tmp/r-n5a-before-production-mobile.log`,
`/tmp/r-n5a-before-throttled-mobile.log`.
Temporary spec retained at `/tmp/r-n5a-throttled-probe.spec.ts`; removed from the
repository after the run.

Real-Carbon component probes also passed: one keyboard step, keyup and blur,
one Undo, Redo and Undo again; sequential transpose/width/highpass/velocity/volume
edits; normal and StrictMode rendering; controlled synchronization of volume and
velocity together; Undo dispatched from a layout effect before passive settings
synchronization, both during an active gesture and after its history entry
became available. Final probe run: **4 passed**, 2.72 s. The harness checked both
the real context values and slider ARIA values, plus Undo/Redo availability.
Source is retained at `/tmp/r-n5a-component-probes.tsx`, and logs at
`/tmp/r-n5a-probe-keyboard.log`, `/tmp/r-n5a-probe-layout.log`,
`/tmp/r-n5a-probe-layout-active.log`. These passing probes are not committed as
regressions that caught this bug.

One additional exploratory probe put key events for two different sliders into
one unflushed React `act` batch. It entered a CPU-bound render loop and was
terminated after approximately 28 seconds. That synthetic ordering does not
establish the reported sequential one-step/Tab/Undo mechanism, and was removed.
Log: `/tmp/r-n5a-probe-batch.log`.

## Original CI evidence

Read the cited fork's
[Quality run 48452682647](https://github.com/sscommander79/op-patchstudio/actions/runs/48452682647),
Mobile Chrome job `148832639265`, and its
[retained artifact](https://github.com/sscommander79/op-patchstudio/actions/runs/48452682647/artifacts/16358307015).
The artifact metadata binds it to
`c0ce99dccb3b685e6d9f894adacf92aae277b4d0`.

Confirmed: the first multisample keyboard audit attempt failed at velocity
sensitivity, expected `20`, received `21` throughout 14 assertion polls. Retry
1 passed. This is one observed failing first attempt, not an estimated recurring
failure rate.

Downloaded the artifact only into `/tmp/r-n5a-ci-mobile-chrome/`. Parsed the
original failed `trace.zip` as JSON, including resolving its snapshot references.
At trace time 163110.102 the slider is `21`, Undo enabled and Redo disabled.
Undo click `call@6555` starts at 163150.073; its actionability log reports the
button visible/enabled/stable, then click completed at 163203.955. Snapshots at
163214.492, 163224.427 and 168228.678 still show slider `21`, Undo enabled and
Redo disabled. No captured snapshot shows restoration to `20`.

The trace contains no reducer-action log or proof that the native click reached
the React handler. It cannot distinguish an undelivered click from Undo followed
by a new edit between snapshots. The only console error is a 404 for
`/__opstudio/build.json`; it is not evidence for a slider/history cause.

## Verification and skipped gates

| Command / check | Actual result |
| --- | --- |
| `npm run pre-commit` | PASS, exit 0; runs the repository `check` pipeline |
| `npm run typecheck` within that pipeline (`tsc -b --pretty false`) | PASS; used the build's typecheck instead of `npx tsc --noEmit` |
| `npm run lint` within that pipeline | PASS |
| `npm test` within that pipeline (`vitest --run`, equivalent to `npx vitest run`) | PASS: 155 files, 1,591 tests, 28.15 s |
| `npm run build` within that pipeline | PASS: TypeScript, Vite, PWA verification; Sass deprecation and chunk-size warnings |
| `npx vitest run src/test/context/projectHistory.test.tsx src/test/components/ProjectCarbonSliderHistory.test.tsx` | PASS: 2 files, 10 tests, 1.13 s |
| Fresh build before production reproduction | PASS; log `/tmp/r-n5a-build-before.log` |
| Full settings audit, Mobile Chrome, 30 repeats, without `-g` | NOT RUN; reproduction stop reached before post-fix verification |
| Full settings audit, Chromium and Firefox, 10 repeats each | NOT RUN; same stop condition |
| Settings-related specs once on Chromium/Firefox/WebKit | NOT RUN; same stop condition. Relevant existing specs include `settings-control-audit`, `audio-settings-audit`, `envelope-control-audit`, `instrument-utility-audit`, and preset import/Undo cases in `file-entry-audit` |

Pre-commit log: `/tmp/r-n5a-pre-commit.log`. During scratch-test development,
one initial build failed because Testing Library `getByRole` does not accept the
Playwright-style `exact` option. Removed that option from the scratch test; the
next build passed. No production change was involved. No verification command
failed twice. The intentionally CPU-bound exploratory probe above was not a
completed passing test.

## Changed files, residual risk and next owner

The only delivered change is **this report**. Temporary component/browser probes
were removed after retaining their source in `/tmp`. No existing assertion,
retry, timeout, workflow, visual baseline, STATUS or GRAPH file was changed.
The pre-existing untracked `output/playwright/opxy-light-20260930/` remains in
place; no task command wrote into it. No subagents or other model CLIs were run.
Vault milestone updates and cold review remain with the integration owner,
outside this implementation worker's scope.

**R-N5a remains unresolved.** A red-test/fix pair and a repaired-app browser matrix
cannot be supplied honestly. Before attempting a repair, the integration owner
should reproduce on the failing Linux CI environment with native click receipt,
gesture actions, settings actions and Undo/Redo history transitions recorded in
one ordered trace. Specifically distinguish (1) no Undo action received,
(2) two entries before Undo, and (3) a settings action after Undo. This would
resolve the ambiguity left by the retained trace without weakening assertions.


## Round 2

**STOP: mechanism unproven; no production fix, red-test commit, or probe push.**
Investigated `c9b627cd187d09f15ceecd6b08f5376041e75a9f` on the assigned
`harness/studio-landing` worktree. The existing untracked
`output/playwright/opxy-light-20260930/` was preserved. This section and its
adjacent evidence files are uncommitted: the project requires a passing
`npm run pre-commit` before committing, and the verification stop below was
reached. No gate was bypassed.

### Deterministic evidence and remaining hypothesis

Created a new RTL probe using the **real** `MultisamplePresetSettings`,
`ProjectToolbar`, `AppContextProvider`, and installed Carbon Slider under
`StrictMode`, with a 393px window. For each of transpose, width, highpass,
velocity sensitivity, and volume it focused the slider, sent ArrowRight and
Tab, then triggered Undo via (1) a user-event mouse click, (2) a user-event
touch press/release, or (3) explicit blur/change on the newly focused control
followed by a user-event click. Each case asserted restoration of the original
slider and context value, `canRedo: true`, and an enabled real Redo button.
All **3 tests passed**, covering **15 one-step/Tab/Undo sequences**; no test
caught the Linux failure. Names: `restores each keyboard edit after Tab and
mouse Undo`, the corresponding `touch Undo`, and `blur-change Undo`.

Source retained in `docs/landing/R-N5a-round2-component-probe.tsx.txt`;
actual output in `docs/landing/R-N5a-round2-component.log.txt` (3 passed,
3.17s). It was run as `src/test/components/RN5aOrdering.test.tsx` with
`npx vitest run src/test/components/RN5aOrdering.test.tsx`, exit 0, then moved
into this evidence directory. This is passing diagnostic evidence, **not a
red regression**. No existing test assertion was changed.

The paired-number-input trigger is not supported for these controls:
`src/components/multisample/MultisamplePresetSettings.tsx:768` and `:803`
set `hideTextInput`; the deterministic tests confirm that Tab's receiving
element is not an input. This refutes that particular candidate in this
sequence, not the overall stale-write hypothesis. JSDOM/user-event is not
native Linux Chromium touch/event scheduling.

The best-supported remaining hypothesis is still a full-mirror write after
Undo: the passive context-to-mirror sync at
`MultisamplePresetSettings.tsx:141`, dispatch inside the functional updater at
`:182–185`, and full 13-action `BATCH_EDIT` at `:190–209` create that possibility.
Carbon's `componentDidUpdate` at
`node_modules/@carbon/react/es/components/Slider/Slider.js:773–803` invokes
`onChange` on internal changes and then synchronizes controlled props. These
source facts do **not** prove a stale callback occurred in the failed CI
sequence. A missed native/React Undo click and a second history entry also
remain unresolved alternatives. No new Linux action log was collected.

### Prepared Linux diagnostic and verification stop

Prepared, but did not push, `harness/rn5a-probe` from the assigned HEAD.
The temporary probe repeated the original multisample keyboard/Tab/Undo
sequence up to 100 times in one Mobile Chrome test with `retries: 0`, attaching
an ordered log of DOM events, dispatches, mirror/context update callbacks,
and committed settings/history lengths. Because Quality explicitly lists
`settings-control-audit.spec.ts`, a temporary import there registered the probe;
no existing assertions or `.github` files were edited. Quality's browser matrix
explicitly uses `PLAYWRIGHT_PRODUCTION=1`; the probe would therefore have
exercised production React, while the deterministic probes used StrictMode.

Retained source: `docs/landing/R-N5a-round2-linux-probe.ts.txt` and
`docs/landing/R-N5a-round2-diagnostic.patch.txt`. The latter is the final,
**unverified** diagnostic draft after lint corrections; it is not app repair
code and must never be merged into the landing branch.

| Command | Actual result |
| --- | --- |
| Deterministic Vitest probe above | PASS, exit 0: 3 tests / 15 sequences |
| `npm run typecheck` on the initial diagnostic draft | PASS, exit 0 |
| `npm run lint` on the initial diagnostic draft | FAIL, exit 1: six lint errors |
| `npm run pre-commit` on that same draft | FAIL, exit 1: typecheck passed, then lint repeated the same six errors; tests/build did not run |
| Required Mobile Chrome settings audit, repeat 30 | NOT RUN: no fix; verification stop |
| Required Chromium/Firefox settings audit, repeat 10 each | NOT RUN: same stop |
| Five settings-related specs on Chromium/Firefox/WebKit | NOT RUN: same stop |
| Landing push / Quality run ID | NOT RUN / none: no fix and stop reached |

Logs are `R-N5a-probe-typecheck.log.txt`, `R-N5a-probe-lint.log.txt`, and
`R-N5a-probe-pre-commit.log.txt`, all under `docs/landing/`.
The six errors were a Fast Refresh export warning for the diagnostic helper,
a Fast Refresh warning for the retained probe's original `.tsx` evidence
extension, and four missing dispatch dependencies after wrapping dispatch.
The standalone lint run and the already-started pre-commit pipeline repeated
those failures before the draft corrections were made. This reached the brief's
**“A verification command fails twice”** stop condition. The second failure
was not a new product finding or evidence of the original CI bug. No further
verification or probe push was attempted after recognizing the stop.

### Cleanup, residual risk, and handoff

All diagnostic source changes were restored to HEAD; the temporary test import
was removed. Only this report and adjacent text evidence remain as task edits.
No production source, existing assertions, retries, timeouts, workflows,
STATUS, GRAPH, or visual baselines changed. No subagents were launched.

**Probe pushes: 0/2.** The remote probe branch did not exist in the initial
`git ls-remote --heads origin harness/rn5a-probe` check, no push occurred, and
the local temporary branch was deleted after returning to
`harness/studio-landing`. There is no remote probe branch to delete and no
probe run/job ID. No diagnostic commit can be merged accidentally.

**Residual risk:** the rare Linux CI failure remains unresolved. The passing
macOS component probes do not establish correct Linux event delivery or exclude
React/Carbon ordering effects. The integration owner should review this stop
and explicitly authorize continuation before using the retained diagnostic
draft; first verify that draft's lint/typecheck, then collect native Linux
click/dispatch/history evidence within the remaining probe-push allowance.
Cold review and vault navigation updates remain with the integration owner,
consistent with this worker's narrow implementation scope.
