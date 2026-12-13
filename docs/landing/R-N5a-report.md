# R-N5a — reproduction stop, no repair claimed

Historical scratch paths below use `scratch-evidence/` as a neutral relative
placeholder for an ephemeral scratch directory, including code snippets.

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

Logs: `scratch-evidence/r-n5a-before-mobile.log`,
`scratch-evidence/r-n5a-before-production-mobile.log`,
`scratch-evidence/r-n5a-before-throttled-mobile.log`.
Temporary spec retained at `scratch-evidence/r-n5a-throttled-probe.spec.ts`; removed from the
repository after the run.

Real-Carbon component probes also passed: one keyboard step, keyup and blur,
one Undo, Redo and Undo again; sequential transpose/width/highpass/velocity/volume
edits; normal and StrictMode rendering; controlled synchronization of volume and
velocity together; Undo dispatched from a layout effect before passive settings
synchronization, both during an active gesture and after its history entry
became available. Final probe run: **4 passed**, 2.72 s. The harness checked both
the real context values and slider ARIA values, plus Undo/Redo availability.
Source is retained at `scratch-evidence/r-n5a-component-probes.tsx`, and logs at
`scratch-evidence/r-n5a-probe-keyboard.log`, `scratch-evidence/r-n5a-probe-layout.log`,
`scratch-evidence/r-n5a-probe-layout-active.log`. These passing probes are not committed as
regressions that caught this bug.

One additional exploratory probe put key events for two different sliders into
one unflushed React `act` batch. It entered a CPU-bound render loop and was
terminated after approximately 28 seconds. That synthetic ordering does not
establish the reported sequential one-step/Tab/Undo mechanism, and was removed.
Log: `scratch-evidence/r-n5a-probe-batch.log`.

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

Downloaded the artifact only into `scratch-evidence/r-n5a-ci-mobile-chrome/`. Parsed the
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
| Fresh build before production reproduction | PASS; log `scratch-evidence/r-n5a-build-before.log` |
| Full settings audit, Mobile Chrome, 30 repeats, without `-g` | NOT RUN; reproduction stop reached before post-fix verification |
| Full settings audit, Chromium and Firefox, 10 repeats each | NOT RUN; same stop condition |
| Settings-related specs once on Chromium/Firefox/WebKit | NOT RUN; same stop condition. Relevant existing specs include `settings-control-audit`, `audio-settings-audit`, `envelope-control-audit`, `instrument-utility-audit`, and preset import/Undo cases in `file-entry-audit` |

Pre-commit log: `scratch-evidence/r-n5a-pre-commit.log`. During scratch-test development,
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

Source retained in `docs/landing/R-N5a-round2-component-probe.tsx.txt` (pruned before the landing PR; see commit 11a2296);
actual output in `docs/landing/R-N5a-round2-component.log.txt` (pruned before the landing PR; see commit 11a2296) (3 passed,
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

Retained source: `docs/landing/R-N5a-round2-linux-probe.ts.txt` (pruned before the landing PR; see commit 11a2296) and
`docs/landing/R-N5a-round2-diagnostic.patch.txt` (pruned before the landing PR; see commit 11a2296). The latter is the final,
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

Logs are `R-N5a-probe-typecheck.log.txt` (pruned before the landing PR; see commit 11a2296), `R-N5a-probe-lint.log.txt` (pruned before the landing PR; see commit 11a2296), and
`R-N5a-probe-pre-commit.log.txt` (pruned before the landing PR; see commit 11a2296), all under `docs/landing/`.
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


## Round 3

**STOP: the two-push probe allowance is exhausted; mechanism unproven.**
One native Linux probe passed. The adjusted second probe failed during
Playwright collection, before executing any slider sequence. This is a
diagnostic configuration error, not a reproduction of the app failure.
No production repair or deterministic red-test/fix pair is claimed.

### Authority, source and preserved round-two work

The integration owner explicitly authorized continuation, including fixing
ordinary temporary diagnostic lint/type errors. Started at
`c9b627cd187d09f15ceecd6b08f5376041e75a9f` in the assigned landing worktree.
Read `CLAUDE.md` and this entire report before proceeding. The initial landing
`npm run pre-commit` passed (155 files / 1,591 tests, typecheck, lint, build and
PWA verification). Committed the round-two report and text evidence, plus that
fresh verification log, as
`e41f1b328d5ae31e1c6ad25e1abf816cb22e1083`
(`docs: record R-N5a round-two diagnostic stop and evidence`) and pushed only
to `sscommander79/op-patchstudio`.

Created `harness/rn5a-probe` from that commit and applied the retained patch
and probe source. Contrary to the earlier draft's lint failures, the retained
final draft passed both `npm run lint` and `npm run typecheck` without further
source corrections. All probe code remained on the temporary branch.

### Probe runs and evidence limits

| Attempt | Revision / run / Mobile Chrome job | Actual outcome |
| --- | --- | --- |
| Local macOS production probe | First diagnostic draft, `PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/settings-control-audit.spec.ts --project="Mobile Chrome" -g "R-N5a ordered Linux probe" --workers=1` | PASS: 1 test, 1.3 minutes; attached counter proves **1,000** completed edit/Tab/Undo sequences (100 sweeps of 10 sliders). |
| Probe push 1 of 2 | `f0d6c3df225317c88049e65c5c62c260c30c3eaf`; [Quality run 48461754819](https://github.com/sscommander79/op-patchstudio/actions/runs/48461754819); [Mobile Chrome job 148863569716](https://github.com/sscommander79/op-patchstudio/actions/runs/48461754819/job/148863569716) | Job **success**: 92 passed, 7 skipped, 5.7 minutes. Probe passed in 2.9 minutes, completing its 100-sweep loop. The native per-control counter was not retained; do not treat the local counter as a measured Linux count. |
| Probe push 2 of 2 | `cc80a093390cb9981aabc322b61210e24ae8c7b0`; [Quality run 48462911617](https://github.com/sscommander79/op-patchstudio/actions/runs/48462911617); [Mobile Chrome job 148867523222](https://github.com/sscommander79/op-patchstudio/actions/runs/48462911617/job/148867523222) | Job **failure before test execution**: Playwright rejected `test.use({ trace: 'on' })` inside the imported describe group. **0** of the intended 200 sweeps ran. No app failure ordering was captured. |

These are Mobile Chrome job outcomes, not claims that the entire Quality
workflow passed. The workflow also contains other browser jobs and a queued
self-hosted visual job; their overall disposition is outside this probe verdict.
All `gh run` commands explicitly selected `-R sscommander79/op-patchstudio`;
all API paths explicitly selected the same fork. No upstream operation occurred.

Native push-1 log excerpt:

```text
2026-12-10T03:13:00.2359821Z  ✓ 69 [Mobile Chrome] ... R-N5a ordered Linux probe ... (2.9m)
2026-12-10T03:13:41.8762684Z  7 skipped
2026-12-10T03:13:41.8762903Z  92 passed (5.7m)
```

Downloaded and inspected push 1's
[Mobile Chrome artifact 16361841540](https://github.com/sscommander79/op-patchstudio/actions/runs/48461754819/artifacts/16361841540).
It contains only two slicing screenshots, now preserved in
`docs/landing/R-N5a-round3-push1-artifact/` (pruned before the landing PR; see commit 11a2296); its inventory is
`R-N5a-round3-push1-artifact-files.txt` (pruned before the landing PR; see commit 11a2296). The prepared probe used a body-only
`info.attach`; the local HTML reporter retained that body, but CI's
`--reporter=github,list` did not save a passing JSON attachment into
`test-results` for the existing artifact upload. Thus **there is no retained
native ordered event log from push 1**. Its passing loop is not causal evidence.

Extracted the local attachment from the HTML report and preserved it as
`R-N5a-round3-local-ordered-log.json.txt` (pruned before the landing PR; see commit 11a2296): `completed: 1000`, 278 events for
sweep 99, monotonically ordered through sequence 27986. Its final Undo is:

```text
seq 27984  DOM:click  BUTTON "Undo", trusted: true
seq 27985  dispatch   { type: "UNDO" }
seq 27986  commit     velocitySensitivity: 20, volume: 69, past: 0, future: 1
```

This is a successful **local** ordering, not a decisive failing Linux excerpt.

The sole adjusted variant doubled the sweep count to 200, wrote the JSON to
`info.outputPath` and attached that file, and attempted always-on tracing.
It passed the full pre-commit pipeline before push. I placed the trace setting
inside the imported describe block and did not validate Playwright collection
for that adjusted variant before pushing. Playwright then rejected it:

```text
2026-12-10T03:16:05.6234501Z ##[error]Cannot use({ trace }) in a describe group, because it forces a new worker.
Make it top-level in the test file or put in the configuration file.
   at rn5a-probe.ts:8
2026-12-10T03:16:05.6590972Z ##[error]Process completed with exit code 1.
```

The pre-commit pipeline does not collect Playwright tests, so its passing result
did not cover this configuration. This avoidable probe error consumed the final
push. There was no third push, rerun, timeout adjustment or assertion change.
Push 2 published no Mobile Chrome artifact; the attempted download returned
`no valid artifacts found to download`, retained in
`R-N5a-round3-push2-download.log.txt` (pruned before the landing PR; see commit 11a2296).

### Mechanism, fix and verification

**Mechanism: unproven.** No failing native event/dispatch/history log exists
from these attempts. The full-mirror-write hypothesis remains supported only
as a source possibility: the passive mirror synchronization at
`src/components/multisample/MultisamplePresetSettings.tsx:141`, updater-side
dispatch at `:182–185`, and full settings batch at `:189–209`. The gesture hook
at `src/hooks/useProjectEditGesture.ts:9`, Undo handler at
`src/components/common/ProjectToolbar.tsx:271`, and history reduction at
`src/utils/projectHistory.ts:143` remain alternative investigation boundaries.
No captured sequence proves a missing native Undo, an extra history entry, or
a settings write after Undo. Those alternatives remain unresolved.

**Fix: none.** No deterministic failing test was invented and no production
source was changed on the landing branch. The requested post-fix browser
matrix is conditional on a proved mechanism and fix, so it was not run.

| Verification | Result |
| --- | --- |
| Initial landing `npm run pre-commit` | PASS: 155 files / 1,591 tests; typecheck, lint, build, PWA verification passed. |
| Probe draft `npm run lint` / `npm run typecheck` | Both PASS; retained separately. |
| Probe push-1 `npm run pre-commit` | PASS: 155 files / 1,591 tests; build and PWA verification passed. |
| Local production Mobile Chrome probe | PASS: 1 test / 1,000 completed sequences. |
| Probe push-2 `npm run pre-commit` | PASS: 155 files / 1,591 tests; build and PWA verification passed; Playwright collection was not covered. |
| Final landing `npm run pre-commit` after cleanup | PASS: 155 files / 1,591 tests; typecheck, lint, build and PWA verification passed; log `R-N5a-round3-final-landing-pre-commit.log.txt` (pruned before the landing PR; see commit 11a2296). |
| Landing full settings audit Mobile Chrome repeat 30; Chromium/Firefox repeat 10 | NOT RUN: no proved mechanism or app fix. |
| Five requested settings-related specs on Chromium/Firefox/WebKit | NOT RUN: same condition. |
| Deterministic red-test / production fix commits | None: no failing ordering to reproduce deterministically. |

Logs, job/API metadata, both probe variants and the final diagnostic patch are
retained under `docs/landing/R-N5a-round3-*` (pruned before the landing PR; see commit 11a2296). The first variant is also fully
represented by the round-two retained sources and temporary commit `f0d6c3d`;
the second by `R-N5a-round3-probe2.ts.txt` (pruned before the landing PR; see commit 11a2296) and
`R-N5a-round3-probe2.patch.txt` (pruned before the landing PR; see commit 11a2296). The ordered JSON, native job logs and artifact
metadata remain text evidence in the landing branch (pruned before the landing PR; see commit 11a2296).

### Probe deletion, scope and handoff

Probing ended at **2/2 pushes**. Ran the required
`git push origin --delete harness/rn5a-probe`, returned to
`harness/studio-landing`, and deleted the local probe branch (last head
`cc80a09`). Verified both `git ls-remote --heads origin harness/rn5a-probe`
and `git branch --list harness/rn5a-probe` returned no refs, exit 0;
receipt: `R-N5a-round3-probe-deletion.json.txt` (pruned before the landing PR; see commit 11a2296).
No probe commit was merged or cherry-picked to the landing branch.

No existing assertion, retry policy, timeout, `.github` file, STATUS, GRAPH or
visual baseline changed. The existing untracked
`output/playwright/opxy-light-20260930/` remains untouched. No subagents or
other model CLIs were run. Cold review and vault updates remain with the
integration owner under this implementation handoff.

R-N5a remains unresolved. Further probing requires a new owner-authorized
allowance. A follow-up should validate Playwright collection before pushing
and retain a file-backed ordered log; the first native pass does not justify
a speculative app repair.

## Round 4–5: hardening

**This is multisample settings hardening. The original Mobile Chrome slider/Undo
CI root cause remains unproven; this change is not claimed as its repair.**
Round 4 left a stopped, uncommitted candidate after its verification limit was
reached. The integration owner authorized round 5, reset that counter, and
explicitly required keeping the remaining exact action-list assertion unchanged.
Round 5 completes the candidate by suppressing same-value scalar writes.

Round 4 began at `cf25224940bdc29dbfdf39fea4795d0cc1d198aa`; round 5 resumed at
`1bc219d0cc204cecd774fc0febda1153d0f09ca0` on `harness/studio-landing` in the
assigned `<home>/Developer/AI/OP Patch Studio/op-patchstudio-landing` worktree.
Read `CLAUDE.md` and this report in full. The production implementation is
`f8a80d8cae7119f9dad1e8d31a147f519bc3860e`
(`fix(multisample): dispatch only changed settings outside state updaters`).

### Useful finding and scope of the evidence

On the old implementation, **one keyboard step emitted two full 13-field
`BATCH_EDIT`s under StrictMode**, and React warned that `AppContextProvider`
was being updated while rendering `MultisamplePresetSettings`. The scalar
handler dispatched inside a functional local-state updater. The constructed
queued-context test also showed a width write of 37 being overwritten to 0
when the subsequent scalar handler wrote all fields from its stale mirror.
These are deterministic hardening findings, not a captured failing native CI
ordering. The original trace still cannot distinguish an undelivered Undo click
from a subsequent settings edit or an extra history entry.

The round-4 candidate removed that mirror and dispatched individual fields.
It preserved width 37, but Carbon Slider echoed `SET_MULTISAMPLE_WIDTH: 37`
while synchronizing the controlled value. The remaining exact action-list test
therefore failed before its Undo assertions. Round 5 uses one shared helper to
return early when an outgoing scalar payload equals that field's current context
value. Numeric reducers store these payloads directly; tuning root retains its
existing `parseInt` conversion before the comparison. No new rounding or
conversion was introduced. Gesture begin/end bookkeeping remains unguarded;
reset and the envelope-preset batch retain their existing batching.

### Changed files and preserved assertions

- `src/components/multisample/MultisamplePresetSettings.tsx:95` reads settings
  directly from context; the local mirror, passive synchronization and
  dispatching functional updater are removed. The shared same-value guard is at
  `:98`. All eleven scalar controls use it, at `:362`, `:403`, `:440`, `:564`,
  `:605`, `:655`, `:695`, `:745`, `:785`, `:834` and `:875`, dispatching only
  their own field. The six sliders retain their existing release/keyup/blur
  gesture bindings. Import still calls the existing provider at `:135`.
  Reset at `:138` and its explicit 13-action defaults batch at `:144` remain
  atomic. Envelope handlers at `:166`, `:170` and `:174` dispatch outside
  updaters; the preset retains its two-action batch.
- `src/test/components/MultisamplePresetSettingsHardening.test.tsx:1` adds real
  provider/reducer and Carbon control coverage under StrictMode. Its wrapper
  records actions and forwards every action to the actual provider. The six
  isolated keyboard cases start at `:93`, scalar isolation at `:102`, queued
  context/exact actions/Undo at `:111`, multi-step gesture history at `:128`, and
  atomic reset/Undo/Redo at `:146`. Round 5 changes no test text.
- `docs/landing/R-N5a-report.md:433` replaces the incomplete round-4 section
  with this final rounds-four-and-five record. No raw logs are added.

**Test-file correction, without amend:**
`b38dd4f90d37c39fc599b8eb2795d35b8e722ada`
(`test: require isolated multisample settings writes (red)`) mistakenly placed
the new tests in the existing `MultisamplePresetSettings.test.tsx` file.
`1bc219d0cc204cecd774fc0febda1153d0f09ca0`
(`test: preserve existing multisample assertions alongside hardening cases (red)`)
restores the original file byte-for-byte from `cf25224` and puts the new cases
in the separate Hardening file. The net test diff from `cf25224` only adds that
new file. No pre-existing assertion was changed, and no assertion in the
corrected red tests was weakened, deleted or retry-wrapped.

### Red → green evidence

The preserved-assertion red command on the old implementation was:

```sh
npx vitest run src/test/components/MultisamplePresetSettingsHardening.test.tsx src/test/components/MultisamplePresetSettings.test.tsx
```

It exited 1 with **9 failed / 5 passed**, 2.10 seconds. All four original tests
passed; nine of the ten new cases were red. The earlier misplaced run was
9 failed / 1 passed and did not include the displaced original tests; it is
not the preserved-assertion evidence.

| Hardening contract | Old implementation | Final implementation |
| --- | --- | --- |
| Six one-step keyboard cases dispatch one field once | Six failures; each step emitted two full 13-field batches | All six pass, exactly one changed-field action each |
| Scalar edit writes no unrelated fields | Failed; other twelve fields written twice | Pass; only the volume action is emitted |
| Context change queued before scalar handler/passive sync survives | Failed; width 0 instead of 37 | Pass; width 37, exactly two expected actions; Undo restores linear portamento and retains width 37 |
| Multi-step gesture is one history entry | Passed before | Pass; two gestures undo to 2 then 0, Redo restores 2 |
| Explicit reset is one undoable batch | Failed; five full batches | Pass; one 13-action batch, Undo and Redo restore expected settings |

The final round-5 targeted command was:

```sh
npx vitest run src/test/components/MultisamplePresetSettingsHardening.test.tsx src/test/components/MultisamplePresetSettings.test.tsx src/test/context/projectHistory.test.tsx src/test/components/ProjectCarbonSliderHistory.test.tsx
```

It exited 0: **4 files / 24 tests passed**, 1.86 seconds. All ten hardening cases,
the four original component cases and ten context/Carbon history cases passed.
This includes the formerly unreached queued-context test's Undo assertions.
The tests are unchanged from the corrected red commit.

### Verification results

Historical round-4 failures remain recorded here rather than erased by the
successful continuation. Logs remain ephemeral under `scratch-evidence/r-n5a-round4-*` and
`scratch-evidence/r-n5a-round5-*`; none is committed in this round. Round 5 had zero
verification command failures. No retries, assertion changes, timeout changes,
workflow changes or visual-baseline updates were used.

| Round / command or check | Actual result |
| --- | --- |
| Round 4 initial `npm run pre-commit`, before new tests | PASS: typecheck, lint, 155 files / 1,591 tests, build and PWA verification |
| Round 4 new-test typecheck and targeted ESLint | Both PASS |
| Round 4 final intentional red command above | Expected FAIL: 9 failed / 5 passed, including all four original tests passing |
| Round 4 first four-file targeted post-change run | FAIL: 10 failed / 14 passed, one unhandled error; an edit-script abort left missing `updateSetting` references |
| Round 4 typecheck of that incomplete edit | FAIL: 11 missing `updateSetting` references; callbacks then completed |
| Round 4 second four-file targeted post-change run | FAIL: 1 failed / 23 passed, 2.79 s; Carbon's same-value width echo violated the exact action list; verification stop reached |
| Round 4 already-started candidate pre-commit | FAIL: typecheck/lint passed; 155 files passed / 1 failed, 1,600 tests passed / 1 failed, 17.82 s; build/PWA not reached |
| Round 4 browser matrix / fix or report commit / push | Not run after stop; production candidate and section left uncommitted; no Quality run |
| Round 5 four-file targeted command above | PASS: 4 files / 24 tests, 1.86 s, exit 0 |
| Round 5 `npm run pre-commit` | PASS: typecheck, lint, 156 files / 1,601 tests (17.41 s), production build and PWA verification; exit 0. Sass deprecation and chunk-size warnings remain |
| Round 5 settings audit, Mobile Chrome, repeat 30 | PASS: 180 tests, 1.5 min, exit 0; 30 multisample keyboard/Undo repetitions |
| Round 5 settings audit, chromium, repeat 10 | PASS: 60 tests, 32.1 s, exit 0 |
| Round 5 settings audit, firefox, repeat 10 | PASS: 60 tests, 1.1 min, exit 0 |
| Round 5 five audit specs once each on chromium, firefox and webkit | PASS: 96 tests, 32 per browser, 50.0 s, exit 0; no failures or skips |
| Round 5 multisample import/export and archive round trips on chromium | PASS: 3 selected `export-workflow.spec.ts` cases, 8.2 s, exit 0 |

All five browser commands exited 0: **399 passed, zero failures, zero skips**.

Per-browser counts for the once-each audit matrix:

| Spec | chromium | firefox | webkit |
| --- | --- | --- | --- |
| `settings-control-audit` | 6 passed | 6 passed | 6 passed |
| `audio-settings-audit` | 2 passed | 2 passed | 2 passed |
| `envelope-control-audit` | 2 passed | 2 passed | 2 passed |
| `instrument-utility-audit` | 3 passed | 3 passed | 3 passed |
| `file-entry-audit` | 19 passed | 19 passed | 19 passed |

Round-5 browser runs use the unmodified local development-server configuration,
5 workers and zero retries (`CI` and `PLAYWRIGHT_PRODUCTION` unset). They do not
claim production Linux CI coverage.

Browser commands:

```sh
npx playwright test tests/e2e/settings-control-audit.spec.ts --project="Mobile Chrome" --repeat-each=30
npx playwright test tests/e2e/settings-control-audit.spec.ts --project=chromium --repeat-each=10
npx playwright test tests/e2e/settings-control-audit.spec.ts --project=firefox --repeat-each=10
npx playwright test tests/e2e/settings-control-audit.spec.ts tests/e2e/audio-settings-audit.spec.ts tests/e2e/envelope-control-audit.spec.ts tests/e2e/instrument-utility-audit.spec.ts tests/e2e/file-entry-audit.spec.ts --project=chromium --project=firefox --project=webkit
npx playwright test tests/e2e/export-workflow.spec.ts --project=chromium -g "imported multisample settings survive|library reload restores saved multisample settings|portable project restores sparse audio"
```

The selected export cases cover imported multisample settings surviving real
audio upload/export, library reload restoring multisample settings while keeping
the drum kit, and portable-project sparse-audio restoration with import Undo/Redo.

### Residual risk and integration handoff

The original rare Linux Mobile Chrome failure remains unresolved as a causal
claim. Deterministic StrictMode action/history tests and local macOS browser
passes cannot prove Linux native event delivery or exclude every React/Carbon
ordering. The guard compares against the current render's context snapshot;
it suppresses controlled-value echoes but does not serialize all hypothetical
same-batch interactions. The existing history layer still determines semantic
no-ops and grouping. No provider, history, import/export implementation or other
production component was modified. Quality acceptance is pending the subsequent
push; its run ID is reported in the implementation handoff without claiming CI
success.

No `.github/**`, `docs/landing/STATUS.md`, `docs/landing/GRAPH.md`, retry policy,
timeout or visual baseline changed. The pre-existing untracked
`output/playwright/opxy-light-20260930/` remains untouched. No amend, force push,
probe branch, upstream operation, subagent or other model CLI was used.
Cold cross-family review, vault navigation updates and final integration
acceptance remain with the integration owner under this implementation brief.

### Round 6: review fixes

Round 6 starts at `93a06dc` on `harness/studio-landing`, applying the lead's
round-one cold-review dispositions. The implementation scope remains the
multisample component, its separate Hardening test file and this report.
Cold cross-family review, vault navigation updates and integration acceptance
remain with the lead; this worker did not start another agent.

The same-value guard covers the **11 scalar controls**. `setSetting(key, value)`
now obtains both the current value and action type from the same field key.
A const map contains the eleven field/action pairs; `Extract<AppAction, ...>`
selects the corresponding payload type, and `NoInfer` prevents the value from
widening the inferred field key. The helper follows all hook calls, compares
`settings[key] === value`, and uses one narrowly documented action-construction
cast, with no `any`. All eleven handlers use it; tuning root retains `parseInt`.
The reset-only helper is renamed `dispatchResetBatch`, with the same action
order and behavior.

Envelope handlers are deliberately unguarded because their payloads are objects.
`projectHistory`'s `sameProject` already makes same-value envelope writes history
no-ops (`src/utils/projectHistory.ts:163`); this behavior is unchanged from before.
Gesture bookkeeping and the envelope-preset batch also retain their behavior.

**Lead verification of behavior preservation, checked against source:** every
`SET_MULTISAMPLE_*` reducer case in `src/context/AppContext.tsx:731-821` writes
only its own field, with no cross-field side effects. The following envelope
setter cases do the same. `BATCH_EDIT` is only a reduce over its actions
(`src/utils/projectHistory.ts:158-161`); searching `src` finds no other consumer.
Therefore one changed-field action yields the same state as the old 13-field
batch whenever the local mirror was fresh. The stale-mirror overwrite and
same-value dispatch suppression are the deliberate hardening differences.

**Precision correction:** **9 of the 10** new round-4 tests were red on the old
code. `keeps one history entry per multi-step keyboard gesture` already passed.
This is not a claim that all ten were red.

Round-6 test additions preserve every existing assertion:

- `one %s select or toggle edit dispatches only its field and supports Undo`:
  five cases for playmode, tuning root, loop enabled, loop on release and
  portamento type. Each checks the exact single action, the complete resulting
  settings object and Undo to the original settings.
- `re-selecting the current %s option dispatches nothing`: three cases for all
  selects, asserting an empty action list and unchanged settings.
- `suppresses the %s controlled-value echo after Undo`: six cases for transpose,
  width, highpass, velocity sensitivity, volume and portamento amount. Each
  makes a real keyboard change, clears recorded actions, then changes context
  through Undo. It checks restored settings, Carbon's resynchronized
  `aria-valuenow`, and no echoed setter action for that field.
- `resets explicit defaults as one undoable step`: adds deep equality of the
  complete 13-action reset payload, explicitly reconstructing
  `createTrueDefaultSettings()` and preserving every original assertion.

The Hardening file now has **24 tests**, up from ten; the four-file targeted
suite has **38 tests**, up from 24. The test-only commit passes on the pre-refactor
source, as expected: it tests the guards already introduced in round 5.

**Mutation evidence:** temporarily removed the shared
`if (action.payload === currentValue) return` from the round-5 implementation,
then ran:

```sh
npx vitest run src/test/components/MultisamplePresetSettingsHardening.test.tsx -t "controlled-value echo after Undo"
```

Expected exit 1: **all six selected echo cases failed**, 18 unrelated cases
were filtered out, duration 1.51 s. Each failure was the empty setter-action
assertion receiving that field's echoed default value after Undo. The original
component was restored byte-for-byte in a `finally` block before any commit;
no mutated code or raw logs are committed. With the guard restored, the
four-file suite passes all 38 tests. Seven temporary `@ts-expect-error` probes
also passed typechecking: boolean/foreign-option playmode, foreign-option
portamento, string volume, numeric loop toggle, envelope key and unknown key
are rejected. The probes were then removed and the candidate restored
byte-for-byte.

**Residual risks:** Carbon clamps imported out-of-range slider values and echoes
the clamped value, which dispatches a real change. This predates the hardening
and is not addressed here. The guard compares against the current render's
context; Carbon's `componentDidUpdate` callback dispatch flushes synchronously,
so a same-field A→B→A sequence before a re-render is theoretical. The tests
exercise synchronous Carbon resynchronization through the real provider;
they do not prove every possible native event ordering or the original Linux
Mobile Chrome root cause.

#### Round-6 verification

| Command / stage | Actual result |
| --- | --- |
| Required four-file Vitest command before source refactor | PASS: 4 files / 38 tests, 3.18 s, exit 0 |
| Temporary no-guard mutation, six selected echo tests | Expected FAIL: all 6 failed / 18 filtered out, 1.51 s, exit 1; original restored |
| Seven temporary negative type probes with `npm run typecheck` | PASS: all seven invalid calls rejected, exit 0; probes removed |
| `npm run pre-commit` before test commit | PASS: typecheck, lint, 156 files / 1,615 tests (24.97 s), production build and PWA verification, exit 0 |
| Required four-file Vitest command after source refactor | PASS: 4 files / 38 tests, 2.69 s, exit 0 |
| First post-refactor `npm run pre-commit`, overlapping Mobile Chrome | FAIL: 155 files passed / 1 failed, 1,614 tests passed / 1 failed (44.47 s); `audioImportPreflight` test `bounds hostile chunk tables before making unbounded slice reads` hit its existing 5,000 ms timeout. Typecheck/lint passed; build/PWA not reached; exit 1 |
| First Mobile Chrome repeat-10 command, overlapping pre-commit | FAIL: 59 passed / 1 failed (47.9 s), exit 1. Multisample transpose stayed at 1 instead of 0 after Undo (`settings-control-audit.spec.ts:66`) |
| Second post-refactor `npm run pre-commit`, run on its own | PASS: typecheck, lint, 156 files / 1,615 tests (17.20 s), production build and PWA verification, exit 0 |
| Second Mobile Chrome repeat-10 command, run on its own | PASS: 60 tests, 31.2 s, exit 0 |
| Chromium settings audit, once | PASS: 6 tests, 5.9 s, exit 0 |
| Firefox settings audit, once | PASS: 6 tests, 9.1 s, exit 0 |

The first overlapping failures are preserved rather than replaced by the later
results. Overlap is an observed condition, not a proved cause of either failure.
The Mobile Chrome failure does not establish why Undo left transpose at 1.
Each failed verification command had one second attempt, with the same
command, assertions, timeouts and configuration; neither failed twice. No automatic retry policy
was changed. Sass deprecation and build chunk-size warnings remain.

Required targeted command:

```sh
npx vitest run src/test/components/MultisamplePresetSettingsHardening.test.tsx src/test/components/MultisamplePresetSettings.test.tsx src/test/context/projectHistory.test.tsx src/test/components/ProjectCarbonSliderHistory.test.tsx
```

Required browser commands (executed separately):

```sh
npx playwright test tests/e2e/settings-control-audit.spec.ts --project="Mobile Chrome" --repeat-each=10
npx playwright test tests/e2e/settings-control-audit.spec.ts --project=chromium
npx playwright test tests/e2e/settings-control-audit.spec.ts --project=firefox
```

The final required browser invocations pass **72 tests**, zero failures and
zero skips. Including the first Mobile Chrome attempt, the browser commands
record **131 passed / 1 failed** across 132 executions. Local macOS results do
not establish Linux CI success or resolve the native slider/Undo failure.

Implementation commits, in passing order:

- `fc9c6ee5e9378d676d1ce2d7c3d6fb2fca384481` —
  `test: cover multisample selects, toggles and slider echo suppression`.
- `3cfe7fb51bf4ad0fb8e6d3d9cfb29e763ca9380e` —
  `refactor(multisample): key same-value guard by settings field`.

The report commit and fork Quality run ID are supplied in the final worker
handoff after the push; no CI success is claimed and the worker does not wait
for Quality. No `.github/**`, status/graph records, visual baselines, drum
component, provider or reducer changed. The protected untracked output directory
remains untouched. No assertion was weakened, deleted or retry-wrapped, and no
amend, force push or upstream operation was used. Raw verification logs and
failure context remain ephemeral outside the committed artifacts.

## Round 7

**STOP at the file-scope boundary: reproduced and classified as (i), Undo never
dispatched. No app repair or deterministic red/fix pair is claimed.** Started
at `20b7c0ce2c506f46bc26027126e2e6c4227ea4ba` on `harness/studio-landing`
in the assigned landing worktree. Read `CLAUDE.md` and the entire report,
including the Round-6 verification table. The round-4/5 hardening stays intact.

### Contention recipes and measured rates

macOS arm64, 10 logical CPUs; the existing local development-server Playwright
configuration was used, with zero retries and unchanged assertions/timeouts.
The following are **whole multisample keyboard-audit repetitions**, each of
which exercises the visible sliders until a failure; they are not a claim of
independent per-slider failure probabilities.

| Attempt, before any repair | Actual result | Multisample keyboard failure rate |
| --- | --- | --- |
| Unmodified source and full settings audit, repeat 30, concurrent single `npx vitest run` | 180 passed, 1.9 min; 30 multisample keyboard repetitions | 0/30 |
| Temporary diagnostics and original keyboard tests, repeat 50 per instrument, 5 workers, eight continuous `yes` processes | 99 passed / 1 failed, 1.4 min; drum 50/50, multisample 49/50 | **1/50 (2%)**, multisample repeat index 13, transpose expected 0 / received 1 |
| After repair, same contention recipe | Not applicable: no repair within the authorized scope | Not measured |

For the first attempt, a Python wrapper started `npx vitest run` with
`subprocess.Popen`, then immediately ran this command and waited for both:

```sh
npx playwright test tests/e2e/settings-control-audit.spec.ts --project="Mobile Chrome" --repeat-each=30
```

Vitest finished after 43.94 s with 1,613 passed / 2 failed: existing 5,000 ms
timeouts in `RecordingModal` and `audioImportPreflight`. That invocation was
intentional load, not a verification gate; the browser run continued after
Vitest finished. No timeout was increased.

Exact sustained-load wrapper for the decisive instrumented attempt (run from
the landing worktree; `CI`, `PLAYWRIGHT_PRODUCTION` and `RN7_THROTTLE` unset):

```python
import os
import subprocess

loads = []
try:
    for _ in range(8):
        loads.append(subprocess.Popen(['yes'], stdout=subprocess.DEVNULL))
    env = os.environ.copy()
    env['RN7_RUN'] = 'yes8'
    with open('scratch-evidence/rn5a-r7/yes8-mobile.log', 'w') as output:
        result = subprocess.run([
            'npx', 'playwright', 'test', 'tests/e2e/rn7-probe.spec.ts',
            '--project=Mobile Chrome', '-g', 'keyboard change and undo',
            '--repeat-each=50', '--workers=5',
        ], env=env, stdout=output, stderr=subprocess.STDOUT)
finally:
    for load in loads:
        load.terminate()
    for load in loads:
        load.wait()
```

The temporary probe imported the **unchanged** `settings-control-audit.spec.ts`
and registered before/after hooks on its existing test object. Thus these are
the original keyboard steps and assertions, without retries or extra settling
waits. `addInitScript` recorded DOM keydown/keyup/blur/focus, pointer/mouse
press/release/click and ARIA mutations into one ordered browser log. Temporary
source diagnostics recorded gesture BEGIN/END attempts, dispatch type/payload,
reducer before/after history lengths/group and complete multisample settings,
and provider commits. Each record included current Carbon ARIA values and
Undo/Redo disabled state. The probe saved one local JSON per test and attached
the failing JSON to the Playwright result.

Diagnostic source and the temporary spec remain only in ephemeral
`scratch-evidence/rn5a-r7/diagnostic.patch` and `scratch-evidence/rn5a-r7/probe.ts`; neither lands in
this branch. All eight load processes were terminated and reaped. No CDP
throttling was enabled in either measured run.

### Classified failure and source boundary

The scrubbed, decisive projection is
`docs/landing/R-N5a-round7-failure-log.txt`. Its sequence numbers and browser
`performance.now()` timestamps are retained. All 116 original log records
were checked; reducer double evaluation under development StrictMode is
explicitly distinguished from actual dispatches.

- At 1003.9 ms, one `BEGIN_EDIT` is dispatched; at 1038.2 ms, exactly one
  `SET_MULTISAMPLE_TRANSPOSE` with payload 1 is dispatched. The real provider
  commits context transpose 1; Carbon also displays 1.
- Arrow keyup dispatches `END_EDIT`. At 1100.3 ms, history is **past=1,
  future=0, group=null**, with transpose 1. Tab then blurs transpose; the
  idempotent gesture end does not create another history entry.
- At 1166.9 ms, autosave dispatches `SET_SESSION_SAVE_STATUS: saving`.
  At 1168.2–1168.3 ms, trusted pointerdown/mousedown hit the **Undo button**.
  The save-status reducer and commit run between the down and up events;
  transpose and history remain unchanged.
- At 1201.4–1201.5 ms, trusted pointerup/mouseup instead hit the **Project
  summary**. At 1201.6 ms, the browser's trusted click targets their parent
  **DIV**, not Undo. **There is no `UNDO` dispatch or reducer action anywhere
  in the failing log.** The later `saved` status action also leaves history
  unchanged. The original assertion polls 14 times and still sees 1.

This establishes **(i), Undo never dispatched**, caused at the native click
boundary by different press/release targets. It is not (ii): there is one
settled history entry, not two. It is not (iii): no Undo occurred and no later
transpose setter occurred. It is not (iv): context and Carbon both remain at 1.
The active edit group was already closed, excluding an Undo-with-open-group
explanation for this captured failure.

Relevant unchanged source:

- `src/hooks/useProjectEditGesture.ts:14` makes repeated ends idempotent;
  `src/utils/projectHistory.ts:123` settles the group and `:143` handles Undo.
  The captured reducer follows those contracts; it never receives Undo.
- `src/context/AppContext.tsx:2161` wires the real history reducer. The
  `SET_SESSION_SAVE_STATUS` case at `:1926` updates save metadata;
  `src/utils/projectHistory.ts:163` preserves musical history for that no-op.
- `src/components/common/ProjectToolbar.tsx:175` chooses the changing status
  text; `:218` renders it before the action container; `:271` dispatches Undo
  only from that button's click handler; the adjacent Project summary is at
  `:286`. A click on their ancestor cannot invoke the Undo button handler.
- `src/styles/studio.css:48` allows the toolbar's name/status/actions to wrap;
  `:269` gives mobile actions a two-column grid. The compact name/status sizing
  is at `:586`–`:590`. **Inference:** shortening the save-status text can alter
  wrapping and move the action grid during the press. The captured failing log
  has no geometry, so that exact CSS trigger is not proved. The mismatched
  native targets and absent Undo dispatch are directly observed.

### Repair decision, verification and residual risk

**No repair.** The demonstrated delivery failure is in the project toolbar's
native pointer/click path. A proper repair needs toolbar/layout investigation
and likely `ProjectToolbar.tsx` and/or `studio.css`, which are outside the
permitted files. Changing the gesture/history reducer or suppressing save-state
updates to accommodate this would not repair the observed click delivery.
The explicit scope-stop condition therefore applies before a deterministic red
regression/fix commit. A follow-up can force a save-status transition between
mouse down/up and measure the toolbar rectangles to establish the exact reflow
trigger within an expanded toolbar scope.

This is **not classified as test-side**: the edit was fully committed, its
history group was closed, and Undo was enabled before the pointer press. The
log does not establish that real-user pointer interaction is correct. No e2e
assertion change is proposed or made.

| Check | Result |
| --- | --- |
| Unmodified audit under concurrent Vitest load | PASS: 180 tests; load-only Vitest timeouts recorded above |
| Instrumented audit under eight continuous CPU burners | Expected diagnostic FAIL: 1/100 tests, specifically 1/50 multisample repetitions; decisive log captured |
| Diagnostic cleanup | All three source files restored byte-for-byte to starting HEAD; temporary spec removed; load processes terminated/reaped |
| Final `npm run pre-commit`, without load | PASS, exit 0: typecheck, lint, 156 files / 1,615 tests (17.38 s), production build and PWA verification; existing Sass deprecation and chunk-size warnings |
| Deterministic red test / app fix commits | None: toolbar file-scope stop |
| Post-fix Mobile Chrome repeat 30 alone and under contention; chromium/firefox repeat 10; five-spec browser matrix | Not run: no authorized repair candidate |

Only this Round-7 section and the scrubbed decisive excerpt are deliverables.
No production code, existing test, timeout/retry setting, `.github/**`, STATUS,
GRAPH or visual baseline changed. The protected untracked
`output/playwright/opxy-light-20260930/` remains untouched. No subagent,
additional model CLI, amend, force push or upstream operation was used. Cold
review, vault updates and integration acceptance remain with the lead.

**Residual risk:** R-N5a is still unfixed. This local capture explains one
matching transpose failure; it does not prove that the original Linux velocity
failure has the same cause. The exact source of pointer-target movement and its
frequency without instrumentation remain unproved. The 2% measured rate applies
only to this instrumented macOS contention recipe. No after-fix rate or Linux
acceptance is claimed. Report commit/push and any Quality run are supplied in
the worker handoff; no CI success is inferred from publication.

## Round 8: toolbar reflow fix

### Measured regression before repair

Started at `ccbd178c457fd30ed10593a6ee7b78252f69f14d` on
`harness/studio-landing` in the assigned landing worktree. Round-7's captured
missing Undo dispatch is the starting evidence; this round measures geometry.

The new `tests/e2e/toolbar-layout-stability.spec.ts` exercises the complete drum
and multisample workspaces using the real context provider, reducer and history.
A Playwright-only Vite response seam exposes the existing reducer dispatch; no
production hook or application source modification is needed for the red run.
The seam fails explicitly if its unique source marker changes. These tests are
explicitly skipped for `PLAYWRIGHT_PRODUCTION=1`, where Vite source modules do
not exist; Quality also runs the existing functional audits against production
builds (CI acceptance remains pending).
Real startup completes and a real name edit is saved before forcing save metadata.
The test measures all four top-level actions (Undo, Redo, Project, Download) and
all five open Project-menu buttons at every rendered save-status text, including
normal storage errors with Retry and revision conflicts without Retry. Every
x/y/width/height must remain within 0.5 CSS px of the Ready-to-edit baseline.

**Red:** Chromium and Mobile Chrome, native project viewport plus 390×640 and
1280×720, both workspaces: **12 failed / 0 passed**, all on the geometry assertion
(12.14 s, zero retries). Every case reached and attached the complete geometry
matrix; none failed during setup. Both workspaces have identical measurements:

| Profile / viewport | Transition | Action geometry before → after | Measured shift |
| --- | --- | --- | --- |
| Mobile Chrome native 393×727 | Checking saved work… → Saving… | Undo x=26, width=170, height=38; y=344.515625 → 299.328125 | **−45.1875 px y**, also Redo, Project, Download and all five menu buttons; sizes/x unchanged |
| Chromium and Mobile Chrome, 390×640 | Ready to edit → Save failed · Retry (storage error) | Undo x=26, width=168.5, height=38; y=344.515625 → 395.703125 | **+51.1875 px y**, every measured control |
| Chromium and Mobile Chrome, 390×640 | Ready to edit → Save failed · Retry (another-tab conflict) | Undo y=344.515625 → 378.359375 | **+33.84375 px y**, every measured control |
| Chromium and Mobile Chrome, 1280×720 | Ready to edit → Save failed · Retry (storage error) | Undo x=840.90625, width=64.5625, height=38; y=193.5625 → 195.5625 | **+2 px y**, every measured control |

At 390×640 and 1280×720, checking/saving/saved/idle text alone did not move the
actions. The 393 px native Mobile Chrome width exposes the exact ordinary
save-transition wrap boundary. This is measured reflow, not a history failure.
The error/retry nodes add a second, separately measured source of action movement.

This was the test-first checkpoint; repair and final verification follow.

### Repair and first green evidence

`src/styles/studio.css:49` gives name, status and actions explicit grid tracks.
At phone widths (`:271`) name/status/actions each occupy their own row, so
shorter status text cannot share a line with the name and pull the actions up.
At intermediate widths or enlarged text the container query at `:879` gives
actions a dedicated full-width row, while preserving the compact desktop row.
The query scales in rem units so enlarged text can reflow without clipping.
`src/components/common/ProjectToolbar.tsx:329` moves error/retry feedback to a
separate full-width grid row **after** the actions (`studio.css:50`); its
appearance and height cannot displace the preceding controls.

The existing `role="status"` remains at `ProjectToolbar.tsx:219`; full status
text remains in the DOM for announcements, and the title now includes the full
status (or error) at `:220`. A single-line span (`studio.css:54`) allows ellipsis
if space is constrained without changing row height. Retry and conflict logic
are retained. No history, slider, gesture or autosave implementation changed;
status dispatches are neither suppressed nor delayed.

First green run, identical test/assertions and commands as red: **12 passed**
(9.64 s), **maximum delta 0 CSS px** for every measured x/y/width/height in all
12 cases. At native Mobile Chrome width, Undo stays x=26, y=344.515625,
width=170, height=38 for every save state. The error transitions also have
zero movement. The red commit is `7a7ffff`; final-candidate checks follow below.

### Verification method and protected evidence

Final-candidate no-load `npm run pre-commit`: **PASS**, typecheck/lint,
156 test files / 1,615 tests (18.17 s), production build and PWA verification.
The red-commit prerequisite also passed the same gate (1,615 tests, 17.54 s).
Only the existing Sass deprecation and chunk-size warnings were emitted.

Final CSS layout/accessibility check: the new spec plus
`large-text-controls.spec.ts` and `studio-design-contract.spec.ts` on Chromium
and Mobile Chrome, 3 workers, zero retries: **61 passed / 7 existing profile
skips / 0 failures** (29.25 s). This includes the compact desktop toolbar
contract and the 150%/200% text-size controls, unchanged assertions.

`npm run test:visual -- --update-snapshots=none`: **12 passed** (38.2 s) on
macOS Chromium with the final CSS. The first candidate had also passed all 12
(38.7 s), before the text-size breakpoint refinement. No baseline or screenshot
assertion was updated; no changed-baseline stop condition occurred. The actual
visual configuration uses 1440×1000 and 390×844; the new regression additionally
covers the brief's 1280×720 and 390×640 and each browser project's native size.

The toolbar/project-menu search selected every spec file containing
`Instrument project controls` or `Project`, plus the five named audit files
(envelope adds one file), 21 files total. An initial broad run was interrupted
before its appearance spec could write its hardcoded captures into the protected
folder: 87 tests had passed, none failed; it is not counted as a completed gate.
The protected 51-file content inventory was unchanged before and after stopping.
To complete the appearance coverage safely, a temporary test-only copy changed
only its `SHOTS` constant to a private temporary capture directory. Reversing that
single replacement was checked byte-for-byte against the untouched original
before and after running. Every assertion and step was retained, report-only
mode was disabled, and the temporary spec was removed in `finally`. The complete
21-file matrix was then run afresh on Chromium, Firefox and WebKit, with no
load, five workers and zero retries. Results follow below.

### Complete no-load browser matrix

**595 passed / 26 failed / 0 skipped**, 396.56 s; no retries. Chromium passed
207/207, Firefox 184/207, WebKit 204/207. The five explicitly named audit files
and the layout regression passed on all three browsers. The broader project
spec coverage does **not** have an all-green verdict.

| Spec | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| settings-control-audit | 6 pass | 6 pass | 6 pass |
| audio-settings-audit | 2 pass | 2 pass | 2 pass |
| envelope-control-audit | 2 pass | 2 pass | 2 pass |
| instrument-utility-audit | 3 pass | 3 pass | 3 pass |
| file-entry-audit | 19 pass | 19 pass | 19 pass |
| toolbar-layout-stability | 6 pass | 6 pass | 6 pass |
| audio-import | 7 pass | 7 pass | 7 pass |
| demo-control-audit | 2 pass | 2 pass | 2 pass |
| exhaustive-surfaces | 37 pass | 19 pass / 18 fail | 34 pass / 3 fail |
| export-workflow | 14 pass | 13 pass / 1 fail | 14 pass |
| final-coverage-gaps | 10 pass | 10 pass | 10 pass |
| focus-control-audit | 7 pass | 7 pass | 7 pass |
| large-text-controls | 16 pass | 16 pass | 16 pass |
| navigation-recovery-regressions | 7 pass | 7 pass | 7 pass |
| recording | 4 pass | 4 pass | 4 pass |
| remaining-surfaces | 10 pass | 6 pass / 4 fail | 10 pass |
| studio-light-appearance (capture-path-only temporary copy) | 13 pass | 13 pass | 13 pass |
| slicing | 5 pass | 5 pass | 5 pass |
| studio-design-contract | 12 pass | 12 pass | 12 pass |
| table-control-audit | 5 pass | 5 pass | 5 pass |
| ux-journeys | 20 pass | 20 pass | 20 pass |

The unchanged failing gates are recorded for lead disposition:

- **22 Firefox animation-settling failures**: `exhaustive-surfaces.spec.ts`
  has eight drum journeys, eight multisample journeys and the two simulated
  200% text-size journeys; `remaining-surfaces.spec.ts` has two multisampling
  guide and two import-review cases. Their existing finite-animation count
  assertion expects zero; it still observes running finite animations at the
  existing 5 s limit. The separate large-text control and layout assertions pass.
- **1 Firefox export-precision failure**:
  `export-workflow.spec.ts:487`, “resample NaN”, expects amplitude 0.5 at
  precision 4, receives 0.5003302693760716 (difference 0.00033026937607161244;
  permitted difference less than 0.00005).
- **3 WebKit keyboard-focus failures** in `exhaustive-surfaces.spec.ts`:
  the 1440 px header/Help keyboard journey does not reach every header control;
  the 1440 px export/demo/confirmation and 390 px preset/restore journeys lose
  their expected dialog focus on Tab press 3.

These failures were not reproduced against the starting source, so they are
**not claimed pre-existing**. No assertion, animation timeout, keyboard policy
or audio processing code was changed to turn them green. The complete matrix
was not retried. Broader repairs and gate acceptance stay with the lead.

### Repeated settings and contention checks

No-load settings audit:
`npx playwright test tests/e2e/settings-control-audit.spec.ts --project=chromium --project=firefox --repeat-each=10 --workers=5 --retries=0`:
**120 passed / 0 failed / 0 skipped**, 99.71 s. The existing selects, sliders,
Project-menu navigation and repeated Back assertions are unchanged.

The contention check runs the full, unmodified settings audit on Mobile Chrome,
`--repeat-each=50 --workers=5 --reporter=json`, with eight concurrent continuous
`yes` processes redirected to the null device. A Python wrapper starts the
eight processes immediately before Playwright and terminates and waits for each
in `finally`. `CI`, `PLAYWRIGHT_PRODUCTION`, `RN7_THROTTLE` and control-audit
instrumentation are unset; no CDP throttling, diagnostics, test retry or timeout
change is used. A second independent run is started only after a successful
first run and complete load-process cleanup. Each full run comprises 300 tests,
including 50 drum and 50 multisample keyboard/Undo repetitions.

| Sustained-load measurement | Full run | Drum keyboard failures | Multisample keyboard failures |
| --- | --- | --- | --- |
| Round 7, before repair plus temporary diagnostics; keyboard tests only | 99 pass / 1 fail, 100 tests | 0/50 | **1/50 (2%)** |
| Round 8, repair, full unchanged settings audit, first independent run | **300 pass / 0 fail**, 191.07 s | **0/50** | **0/50** |
| Round 8, same repair and full audit, second independent run | **300 pass / 0 fail**, 185.30 s | **0/50** | **0/50** |

These rates count whole keyboard-audit repetitions, not independent taps or
per-slider probabilities. Round 7's comparator used diagnostics and keyboard
cases only; Round 8 uses the original full audit without diagnostics. The CPU
recipe and worker count match, while the expanded case mix is disclosed rather
than treated as an identical instrumented experiment. The first run's eight
load processes were terminated and reaped before the second run started.

The final-source three-desktop-browser geometry attachments additionally show
an exact **0 px** maximum delta for all 18 cases (six per browser), including
Firefox and WebKit. The final Chromium/Mobile Chrome layout-contract run also
retains the original zero-movement regression and its unchanged 0.5 px limit.

Both requested contention replications passed: **600 tests total**, zero
failures/retries/skips, and **0/50 multisample keyboard failures in each run**
versus Round 7's 1/50. All eight load processes were terminated and reaped after
each run; a final process inventory found no `yes` process remaining.

### Handoff, scope and residual risk

The red regression is committed independently as `7a7ffff`. The repair commit
contains only `ProjectToolbar.tsx`, toolbar rules in `studio.css`, and this
Round-8 report update; the new regression is the only permanent test addition.
Existing assertions, retries/timeouts, autosave timing, history/gesture/slider
logic, `.github/**`, STATUS, GRAPH and visual baselines are unchanged. A final
51-file SHA-256/content inventory confirms the protected untracked capture
folder is unchanged; the temporary appearance fixture was removed. No amend,
force push, upstream operation or subagent was used. The fork push and its
Quality run ID are supplied in the worker handoff, without inferring CI success.

**Residual risk / acceptance:** the measured Round-7 tap-reflow cause is repaired
at the tested viewports and statuses, with zero action-rectangle delta and two
passing contention replications. This does not prove the original Linux
velocity report has no additional cause, or establish a universal failure
probability. The geometry seam is development-only; production CI acceptance
remains pending. The broad project-spec matrix still has the 26 failures listed
above, without starting-source comparison. The lead owns their disposition,
cold review, vault update and final acceptance; an all-green project verdict is
not claimed. No out-of-scope repair or assertion change was attempted.

The **round-4–6 settings hardening remains an independent fix of real defects**;
the toolbar reflow repair neither replaces that work nor changes its behavior.

## Round 10: production coverage and visual-gate stop

**STOP — NOT ACCEPTED.** The explicit visual stop condition fired:
`npm run test:visual -- --update-snapshots=none` finished **4 passed / 8 failed**
(45.3 s, exit 1). Every workbench screenshot differs; all four launch screenshots
pass. No baseline was changed. Implementation stopped at the first observed
screenshot failure; the already-running suite was allowed to finish. No candidate
fix commit, push, CI run, comparison run, or additional verification followed.
The integration owner must dispose of this stop before work resumes.

Started at `c162253f88e2448dab6869b1b9d99b5bb3da100c` in the assigned
`harness/studio-landing` worktree. Read `CLAUDE.md` and the Round-7/8 evidence.
No delegate was launched; cold review, harness logging and vault navigation updates
remain with the integration owner under the narrow implementation handoff.

### Test-first production reproduction

Committed tests as `174e6ee` (`test: exercise toolbar geometry through production
storage states`). The Vite source-response seam, application dispatch exposure and
production skip are removed. The helper intercepts only native browser APIs:

- startup session-read success callbacks wait for explicit release, exposing the
  real **Checking saved work…** state;
- native session transaction completion callbacks wait for explicit release,
  keeping the application's actual save promise pending and exposing **Saving…**;
  the IndexedDB commit itself has completed, so this measures slow completion
  delivery rather than a still-uncommitted transaction;
- a session `put` throws `QuotaExceededError`, handled by the real transaction/save
  error path; Retry is checked as visible, entirely in the viewport and clickable,
  and its click must increase the native session-put attempt counter;
- a separate same-origin document writes a new native IndexedDB revision token;
  the normal focus/revision check exposes the another-tab conflict. Its alert is
  visible and Retry must be absent. No application module is imported in that tab.

The parameter matrix has **96 cases per browser project**: drum/multisample,
editor/Transfer (without/with inline file actions), 100%/200% root font, and widths
390, 640, 641, 700, 800, 834, 860, 1024, 1280 plus 52rem minus one pixel,
52rem, and 52rem plus one pixel at each root font size. The 390px viewport is
640px tall; the others are 720px tall. Every action rectangle and the name input
are measured, with the status read in the same `evaluateAll`. The original
0.5px movement limit is retained and extended to the name input. Its minimum is
260px, bounded only by available toolbar width. Coordinates include window scroll
offsets so intentional scrolling to Retry does not masquerade as layout movement.
The original nine-action expected list remains exact for editor routes; Transfer
requires its additional three inline actions as well.

Focused red command, before changing application source:

```sh
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/toolbar-layout-stability.spec.ts --project=chromium -g 'file actions 860px 100%' --workers=1 --reporter=list
```

**Expected red: 2 failed / 0 passed / 0 skipped**, both workspaces, both failing
at the final geometry assertion after reaching every intended status and error/
Retry assertion. For example, the name input changes width by **92.265625px**
between Checking and Saving. Thus the production seam reaches real states;
this is not a green result for the repair or the full matrix.

### Stopped application candidate

The following changes remain **uncommitted and not accepted**:

- fixed `minmax(0, 11rem)` status track, minimum 260px name track/input, and
  container-responsive name/status stacking;
- a file-actions modifier giving Transfer actions their own row;
- error-only status title instead of repeating every ordinary status;
- removal of dead name-field flex sizing and conversion of the new toolbar
  width queries to range syntax;
- a mapped `satisfies` constraint connecting each scalar setting value type to
  compatible action payload types, with `setSetting` taking the setting's type;
- reset-batch parameter renamed `defaults`, and removal of stale passive-mirror
  language from the hardening test comment/name. Existing assertions are intact.

The visual gate was checked early to avoid spending the full comparison/browser
budget on a candidate that the brief explicitly forbids accepting. The desktop
workbench differences are 449/443 pixels (light empty/seeded) and 430/433 pixels
(dark empty/seeded), exceeding the unchanged 20px limit. Narrow empty snapshots
change from 390×2181 to 390×2208; narrow seeded snapshots change from 390×2332 to
390×2359, both **+27px** in page height. These are stable screenshot mismatches,
not missing images or baseline updates. The wider input minimum and fixed status
track are candidate causes; no post-stop repair or rerun was attempted.

Scratch evidence is retained under `scratch-evidence/rn5a-r10/`: `layout-red.log`,
`precommit-tests.log`, `precommit-fix.log`, `visual.log`, `visual-artifacts/`
(expected/actual/diff PNGs and error contexts), and `stopped-candidate.patch`.
No raw logs or generated screenshots are committed.

### Verification ledger

| Check | Fresh round-10 result |
| --- | --- |
| Test-first `npm run pre-commit` | PASS, exit 0: typecheck/lint, 156 files / 1,615 tests (24.64s), production build/PWA verification |
| Candidate `npm run pre-commit` | PASS, exit 0: typecheck/lint, 156 files / 1,615 tests (23.39s), production build/PWA verification |
| Focused production Chromium layout red run | 2 expected failures / 0 passes / 0 skips; both reached final geometry assertion |
| Full production layout — chromium | NOT RUN: visual stop; no green claim |
| Full production layout — firefox | NOT RUN: visual stop |
| Full production layout — webkit | NOT RUN: visual stop |
| Full production layout — Mobile Chrome | NOT RUN: visual stop |
| Full production layout — Mobile Safari | NOT RUN: visual stop |
| Development Chromium layout | NOT RUN: visual stop |
| Hardening/settings Vitest targets separately | NOT RUN separately; included in both passing full Vitest runs |
| Mobile Chrome settings audit, repeat 30 | NOT RUN: visual stop |
| Guard mutation check against `settings[key] === value` | NOT RUN: visual stop |
| Temporary negative type probe | NOT RUN: visual stop; normal typecheck passes but rejection is unproved |
| macOS visual suite, baseline updates disabled | FAIL: 4 passed / 8 failed / 0 skipped, 45.3s |
| cf25224 versus final candidate comparison | NOT RUN: visual stop, no temporary worktree created |
| Push / Quality run ID / job conclusions / layout log evidence | NOT RUN / none / unavailable / unavailable: stopped candidate was not pushed |

The visual command was launched while the final pre-commit build was finishing;
there was no artificial load. Its eight failures are stable image differences.
It was not rerun after the mandatory stop. This round has no final acceptance
verification, no claim of a clean base comparison and no CI acceptance claim.

### Base-comparison disposition

The earlier 26 failures remain **unclassified against cf25224**. This stop
prevented both requested Firefox/WebKit runs. No earlier failed test is silently
exempted, and no assertion was changed to avoid a failure.

| Spec group | cf25224 Firefox/WebKit | Candidate Firefox/WebKit | Comparison |
| --- | --- | --- | --- |
| exhaustive-surfaces | Not run | Not run | Unknown: prior 18 Firefox + 3 WebKit failures remain unresolved |
| remaining-surfaces | Not run | Not run | Unknown: prior 4 Firefox failures remain unresolved |
| export-workflow | Not run | Not run | Unknown: prior 1 Firefox resample failure remains unresolved |
| Other 18 specs from the Round-8 21-file list, including the expanded layout spec | Not run | Not run | No fresh comparison; the new layout spec did not exist at cf25224 |

### Corrected evidence wording and settled owner items

The toolbar root cause is **proven for the local macOS reproduction**, using the
Round-7 native event/dispatch log together with the Round-8 geometry. Its
application to the original Linux CI failure is **inferred**, not proven. The
Round-7 log's starting status was **Unsaved changes**, not Ready to edit. The
Ready-to-edit baselines in the distinct Round-8 controlled geometry experiment
must not be substituted for the Round-7 failing sequence. Geometry is the primary
evidence; the later **0/100** multisample contention repetitions are supporting
evidence, not causal proof or a universal failure-rate estimate.

Per the lead's settled CI disposition, coverage is the every-push
**quality-and-chromium** production all-spec run plus the manual/scheduled
all-browser matrix. Adding this spec to the browser-regressions explicit list
is an **owner item**; `.github/**` was not edited. Explicit viewport/font cases
inside the layout spec are needed because every-push CI selects the desktop
Chromium project. Execution of this expanded spec in CI is still unverified.

Owner residual-risk list:

- The error row still pushes content below the toolbar, as before.
- An another-tab conflict displays **Save failed · Retry** with no Retry button;
  this predates this change.
- Disposition of this round's visual mismatch is required before continuing.

Protected workflow files, STATUS, GRAPH and visual baselines have no changes.
The untracked `output/playwright/opxy-light-20260930/` was left alone. No upstream
operation, amend, force-push, additional model, or external publication occurred.

## Round 11

**STOP — NOT ACCEPTED.** The targeted file-actions candidate preserves all
12 macOS baselines, but the unchanged production matrix rejects the preserved
editor layout at a protected screenshot width. The smallest diagnostic change
needed for that editor name minimum changes the narrow baseline by **+27px**
in page height. This is the lead's explicit editor/baseline stop condition.
No fix commit, push or CI run was made. HEAD remains `d2efb43`.

### Targeted candidate and early visual gate

Restored the four stopped Round-10 source files to HEAD, then selectively
reapplied the error-only status title, scalar-setting `satisfies` typing,
`defaults` reset-parameter name and stale comment/test-name cleanup. Added the
`studio-toolbar--file-actions` modifier only when `showFileActions` is true.
Only this variant gets the fixed status track, 260px name minimum, dedicated
actions row and narrow-container stacking. Editor grid rules remain as committed;
removed only ineffective flex sizing from the grid's name-field item. The new
queries use range syntax; existing queries were left intact.

Early `npm run test:visual -- --update-snapshots=none`: **12 passed / 0 failed**,
38.9s, exit 0. This includes the dead-flex-rule removal. No baseline changed.
Production `npm run build`: PASS, exit 0, including TypeScript and PWA verification.

### Production matrix and exact editor failures

Started the unchanged full five-project command in production mode, four workers,
zero retries, JSON reporter. Interrupted it immediately after the minimal visual
diagnostic confirmed the stop condition. It ran for 83.80s and exited 130.
These are **partial results, not an accepted matrix**. The reporter's 422 skipped
aggregate includes interrupted/unstarted cases; none is claimed as coverage.

| Project | Passed | Failed (including timeouts) | Interrupted | Not started |
| --- | ---: | ---: | ---: | ---: |
| chromium | 17 | 41 (7 timeouts) | 4 | 34 |
| firefox | 0 | 0 | 0 | 96 |
| webkit | 0 | 0 | 0 | 96 |
| Mobile Chrome | 0 | 0 | 0 | 96 |
| Mobile Safari | 0 | 0 | 0 | 96 |

Completed Chromium editor failures follow. Widths are CSS pixels; both workspace
and font percentage are part of each unchanged test's title.

| Workspace | Root font | Failure | Exact widths |
| --- | --- | --- | --- |
| drum | 100% | Name minimum | 390 |
| drum | 100% | Retry click timeout | 640 |
| drum | 100% | Name geometry | 641, 700, 800, 831, 832, 833, 834, 860, 1024, 1280 |
| drum | 200% | Retry viewport ratio | 390 |
| drum | 200% | Retry click timeout | 640 |
| drum | 200% | Name minimum | 641, 700, 834, 860 |
| drum | 200% | Name/action geometry | 800, 1024, 1280, 1663, 1664, 1665 |
| multisample | 100% | Name minimum | 390 |
| multisample | 100% | Name geometry | 641, 700, 800, 831, 832, 833, 834, 860, 1024, 1280 |

At 390px/100%, **both editors measure 220.71875px**, below the unchanged
`Math.min(260, available) - 1` requirement of **259px**. At wider 100% editor
sizes, the input width changes by up to **92.265625px** as ordinary status text
changes; the Round-8 action-only geometry result did not cover this new name
rectangle invariant. At 200%, measured name-width changes reach **184.515625px**.
Some enlarged-font cases also move actions vertically. The 640px Retry timeout
includes the open Project popover intercepting the click. The drum 390px/200%
Retry viewport ratio was 0.9974568486 versus the required 1. These are preserved
failures, with no assertion, timeout, retry policy or autosave change.

Transfer is also **not accepted**: completed drum file-actions cases fail at
640px/100% (timeout), 390/641/800/834px at 200% (timeouts), and 700px/200%
(48px action/name vertical movement). Interrupted cases are not classified as
completed failures. Further repair stopped at the confirmed editor visual boundary.

### Minimal editor adjustment and visual evidence

Temporarily added only this diagnostic rule to the otherwise visually passing
candidate, then restored the file byte-for-byte in `finally`:

```css
@media (width <= 640px) {
  .studio-toolbar:not(.studio-toolbar--file-actions) .studio-name-field input {
    min-width: min(100%, 260px);
  }
}
```

This is the smallest name-minimum adjustment tested, **not a complete proposed
repair** for the other matrix failures. The unchanged narrow-light empty drum
screenshot fails stably: expected **390×2181**, actual **390×2208**, a **+27px**
page-height change and 124,696 differing pixels. The rule wraps the name row;
accepting that change needs the owner's baseline disposition. The rule is no
longer in the source. No alternate layout or test workaround was attempted.

Scratch evidence is under `scratch-evidence/rn5a-r11/`: `visual-initial.log`,
`layout-initial.json`, `layout-failures.json`, `layout-artifacts/`,
`minimum-visual.log`, `minimum-width-diagnostic.css`, and
`minimum-visual-artifacts/studio-visual-narrow-light-empty-drum-workbench-chromium/`
with `drum-empty-narrow-light-{expected,actual,diff}.png`.
`stopped-candidate.patch` preserves the uncommitted source candidate.
No raw logs or generated images are added to the repository.

### Mutation, typing and remaining verification

- Temporarily removed the shipped `settings[key] === value` guard. All **6/6**
  selected controlled-value echo-after-Undo tests failed, exit 1. The other 18
  tests were excluded by the focused test-name filter. Restored the guard, then
  ran the complete hardening file: **24/24 passed**, exit 0.
- Temporarily mapped boolean `loopEnabled` to `SET_MULTISAMPLE_VOLUME`.
  `npm run typecheck` rejected the mapping at the `satisfies` constraint with
  **TS2322**, exit 2. Removed the probe and restored the source byte-for-byte.
- `npm run pre-commit`: NOT RUN in Round 11; stopped at the visual boundary.
- Mobile Chrome settings audit with `--repeat-each=30`: NOT RUN; stopped.
- No further verification was run after the stop, other than collecting existing
  output and checking the diff. No test or assertion was weakened or skipped in
  source. The full matrix was intentionally interrupted rather than called green.

### Base comparison and CI disposition

The earlier 26 local failures remain **unclassified against cf25224**. No
comparison worktree was created because the editor visual stop preceded this gate.

| Dev-mode spec | cf25224 Firefox/WebKit | Round-11 candidate Firefox/WebKit | Comparison |
| --- | --- | --- | --- |
| exhaustive-surfaces | Not run | Not run | Unknown; prior 18 Firefox + 3 WebKit failures unresolved |
| remaining-surfaces | Not run | Not run | Unknown; prior 4 Firefox failures unresolved |
| export-workflow | Not run | Not run | Unknown; prior 1 Firefox failure unresolved |

No new commit SHA, push, Quality run ID, job conclusion or CI layout-spec evidence
exists for this stopped candidate. CI coverage remains **quality-and-chromium**
plus the manual/scheduled all-browser matrix. Adding the layout spec to the
browser-regressions explicit list remains an **owner item**. The toolbar root
cause is proven in the local macOS reproduction and inferred for Linux CI;
this round supplies no new Linux proof.

Owner residual risks remain: the error row pushes content below the toolbar;
an another-tab conflict displays **Save failed · Retry** without a Retry button.
The new blocking owner decision is the incompatible narrow-editor name minimum
and protected baseline geometry. The integration owner owns escalation and cold
review; this worker launched no delegates or additional review round.

The source candidate and this stop report remain uncommitted for the lead.
Protected `.github/**`, STATUS, GRAPH and visual baselines were not edited.
The untracked capture folder was left alone. No upstream operation, amend,
force-push or external publication occurred. Vault/harness handoff bookkeeping
remains with the integration owner, as in the narrow Round-10 handoff.

## Round 12

### Authority and final repair

The owner approved the changed toolbar look in the Round-12 handoff: a reserved
status slot on desktop and a separate name/status layout on phones, including
the resulting **+27px** narrow-page height. The extra height comes from the
260px name-input minimum forcing the name label onto a separate line, rather
than from the reserved status slot. This explicitly disposes of the
Round-10 and Round-11 visual stop; their historical sections remain unchanged.
Round 11 was committed as-is in `f9414e7`.

The fixed status track now applies to editor and Transfer routes alike. The
intermediate 52–64rem desktop range reserves 9rem; wider editors and Transfer
reserve 11rem. These widths depend only on the container and font size, never
on save-state text. Names keep a 260px usable minimum,
bounded by available width; narrow containers stack name and status, and actions
get a separate row below the text-scaled width boundary. The file-actions modifier
keeps Transfer's longer action group on its own row. Transfer's selected-name
caption has a separate, single-line instrument/name row with ellipsis, so editing
that echoed name cannot change the preceding caption's height and move controls.

Retry has a 2px vertical scroll margin. Native Chromium scrolling otherwise
rounded its required 11.421875px scroll to 11px in a 641px Transfer case, leaving
its bottom at 720.421875px in a 720px viewport (ratio 0.9904118776). The margin
scrolls it to 718.421875px, ratio 1. This is an app repair; the full-viewport
assertion remains unchanged, including drum 390px/200%.

The error-only status title, mapped `satisfies` typing, `defaults` reset parameter,
comment/test-name cleanup and ineffective name-flex-rule removal from Round 11
are retained. Autosave timing and status dispatches are unchanged.

### Test procedure: preserve every assertion

Old steps: open Project for the baseline and leave its popover open throughout
all save states, including while scrolling to and clicking Retry. At 640px the
popover opened by the test's measurement step intercepted Retry.

New steps: keep Project open through the quota-error geometry sample, close it
before the existing Retry checks/click, then reopen it before the remaining
saved/conflict geometry samples. Every menu action is still measured in every
sample. The exact expected action list, 260px name minimum, 0.5px movement limit,
full-viewport ratio 1, native save-attempt increase, conflict alert and absent
conflict Retry checks are intact. This procedure change is a separate commit,
`24aefd3`, whose message records the old and new steps.

An initial diagnostic procedure that opened/closed Project for every sample
passed 11/12 focused enlarged-text cases but raced the short Unsaved changes
state in one case. It was replaced with the minimal Retry-only dismissal above;
no assertion, delay, timeout or retry policy changed.

### Production layout evidence

Command (final source, zero retries):

```sh
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/toolbar-layout-stability.spec.ts --workers=2 --reporter=json
```

The first complete run was **476 passed / 4 failed**, 324.98s. Only drum and
multisample Transfer 641px/100% on Chromium and Mobile Chrome failed, all at the
unchanged full-viewport Retry assertion. This led to the measured scroll-margin
repair above. The repaired complete run was **480 passed / 0 failed / 0 skipped /
0 flaky**, 313.52s after the compact-row follow-up below (the pre-CI candidate passed
480/480 in 315.55s). Its 480 geometry attachments have maximum absolute delta
**0.0001220703125 CSS px**, below the unchanged 0.5px limit.

| Production project | Passed | Failed | Skipped | Retries |
| --- | ---: | ---: | ---: | ---: |
| chromium | 96 | 0 | 0 | 0 |
| firefox | 96 | 0 | 0 | 0 |
| webkit | 96 | 0 | 0 | 0 |
| Mobile Chrome | 96 | 0 | 0 | 0 |
| Mobile Safari | 96 | 0 | 0 | 0 |

Every project covers both workspaces, editor and file-actions variants,
100%/200% root font, phone and intermediate widths, and the 52rem boundaries.
The previously reported Transfer timeouts, 700px/200% movement, 640px Retry
obstruction and drum 390px/200% viewport check all pass in the final run.

### Reviewed macOS visual baselines

Ran the required updates-disabled command first: **4 passed / 8 expected
mismatches**, 47.4s. All launch screenshots passed. Viewed the eight old/actual/diff
toolbar crops and all four complete narrow old/new page pairs before updating.
Desktop changed pixels are confined to toolbar rows y=134–171. Above the narrow
toolbar, pixels are identical; below it the existing workbench and footer move
with the approved taller toolbar. No content, style or layout change outside the
toolbar, apart from that authorized downstream translation, was found.

Updated only the eight drum cases using:

```sh
npm run test:visual -- --update-snapshots -g 'drum workbench'
npm run test:visual -- --update-snapshots=none
```

Update run: **8/8 passed**, 39.0s. Final complete updates-disabled run:
**12/12 passed**, 39.4s after the compact-row follow-up (39.3s before it).
Baselines were generated on this Mac with the repository's
macOS Chromium configuration, matching the platform of `macos-visual`.
All files below are under `tests/visual/studio-visual.spec.ts-snapshots/`:

| Updated snapshot | Old dimensions → new dimensions |
| --- | --- |
| `drum-desktop-light-chromium-darwin.png` | 1440×1520 → 1440×1520 |
| `drum-desktop-dark-chromium-darwin.png` | 1440×1520 → 1440×1520 |
| `drum-empty-desktop-light-chromium-darwin.png` | 1440×1520 → 1440×1520 |
| `drum-empty-desktop-dark-chromium-darwin.png` | 1440×1520 → 1440×1520 |
| `drum-narrow-light-chromium-darwin.png` | 390×2332 → 390×2359 |
| `drum-narrow-dark-chromium-darwin.png` | 390×2332 → 390×2359 |
| `drum-empty-narrow-light-chromium-darwin.png` | 390×2181 → 390×2208 |
| `drum-empty-narrow-dark-chromium-darwin.png` | 390×2181 → 390×2208 |

The four launch baselines and every screenshot assertion are unchanged.
The eight baseline PNGs are part of fix commit `a2693df`.

### Base comparison for the 26 earlier failures

Created a detached temporary scratch worktree at `cf25224`, using the identical
installed dependency lock and dev-mode Playwright configuration. Ran each spec
separately on Firefox and WebKit for the base and committed candidate `dc0d9db`,
with two workers and zero retries. Reused the unchanged cf25224 base evidence
and repeated all three candidate runs after the compact-row follow-up; the base
worktree had already been removed. The source and tests at that candidate are the
same as the final Round-12 report commit; subsequent edits are report-only.
Comparison uses full suite/test identities and the failing assertion, not just
aggregate counts. No assertions or application behavior were changed for these
runs. Table entries are **passed / failed**.

| Dev-mode spec | Base Firefox | Final Firefox | Base WebKit | Final WebKit | New failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| exhaustive-surfaces | 19 / 18 | 19 / 18 | 34 / 3 | 34 / 3 | 0 |
| remaining-surfaces | 6 / 4 | 6 / 4 | 10 / 0 | 10 / 0 | 0 |
| export-workflow | 13 / 1 | 13 / 1 | 14 / 0 | 14 / 0 | 0 |

All **26 earlier failures reproduce at the same test and assertion on cf25224**:
22 Firefox finite-animation-settling failures, the Firefox resample-NaN precision
failure, and three WebKit keyboard-focus failures. The six runs each retained
zero retries; their expected exit 1 results are comparison evidence, not passing
suites. There are **no new failures** in these three specs. The temporary base
worktree was removed after collecting the comparison, without changing sibling
worktrees or their registrations.

### Remaining verification

- `npm run pre-commit`: PASS, exit 0; TypeScript, ESLint, **156 files / 1,615
  tests** (17.17s), production build and PWA verification.
- Final guard mutation: removing only `settings[key] === value` fails **6/6**
  selected controlled-value-echo-after-Undo tests (18 other cases filtered out),
  expected exit 1, 2.07s. Restored the file byte-for-byte, then the complete
  hardening file passed **24/24**, exit 0, 2.75s. This preceded the passing full
  pre-commit gate. No mutated source was committed.

- Full Mobile Chrome settings audit, dev mode, `--repeat-each=30 --workers=2
  --retries=0`: **180/180 passed**, zero skips/flaky results, exit 0,
  166.73s in the final serial run. This includes all 30 drum and 30 multisample
  keyboard/Undo repetitions, not a filtered subset.

An additional audit used a temporary port-only driver at 5198 while the
comparison used the normal dev server at 5187. It finished **178 passed / 2
failed**, 226.14s: a multisample slider/Undo check lost its element during an
unexpected navigation, and a drum select/Undo click timed out. This failed run
is retained. Its cause is not proven; no product defect or false-positive
classification is asserted from it. Removed the temporary driver and repeated
the unchanged full audit once, sequentially on the normal port, with zero retries.
The 180/180 serial result recorded above is the final audit gate; the failed
concurrent result is not hidden or counted as a pass.

### CI follow-up: preserve the existing compact desktop contract

The first push at `7c4348f` started
[Quality run 48489443621](https://github.com/sscommander79/op-patchstudio/actions/runs/48489443621).
Its production
layout spec passed all **96/96** Chromium cases, and `macos-visual` passed all
12 screenshots on `opps-visual-mac`. However, the existing design-contract test
at 1024px found a separate layout regression: the 11rem fixed status track left
352.5px for the name label and input, forcing the label onto another line. Toolbar
height was 81.1875px (Firefox: 81.2167px) against the unchanged **64px maximum**.
This assertion was correct and was not edited.

`dc0d9db` reserves a fixed **9rem** status track only for 52–64rem containers.
At 1024px it keeps the name input above 260px and the toolbar at approximately
55.4px. Transfer's modifier still preserves its own dedicated actions row.
The original approved 1440px/390px baselines are unchanged. A focused production
run covering 1024px geometry and both desktop compact-height cases on every
project passed **46 cases**, with four existing desktop-contract mobile skips,
zero failures/retries, 33.18s. The complete 480-case production layout matrix,
visual suite, guard check and pre-commit gate were then repeated, as recorded
above. All three base-comparison candidate specs and the 30-repeat settings audit
were also repeated against this final source before the follow-up push.

The first run's complete job conclusions were:

| Job | First-push conclusion | Evidence/disposition |
| --- | --- | --- |
| quality-and-chromium | failure | 384 E2E cases passed, including 96 layout cases; only the 1024px compact-height assertion failed |
| macos-visual | success | 12/12 on the self-hosted Mac, new baselines |
| browser-regressions (firefox, firefox) | failure | only the same compact-height assertion; 96 passed |
| browser-regressions (webkit, webkit) | failure | only the same compact-height assertion; 97 passed |
| browser-regressions (Mobile Safari, webkit) | success | complete job passed |
| browser-regressions (Mobile Chrome, chromium) | failure | browser dependency installation failed before tests: Ubuntu font packages missing from that runner's apt sources |
| scheduled-browser-matrix | skipped | push event, as configured |

No old-job assertion retry was requested. The source repair and follow-up push
start a fresh Quality run for every job, also giving Mobile Chrome a fresh runner
without editing the protected workflow. Its conclusions and final layout log
proof belong in the worker handoff after completion.

### CI disposition, residual risk and handoff

CI coverage remains the every-push **quality-and-chromium** production all-spec
run plus the manual/scheduled all-browser matrix. Adding this layout spec to the
browser-regressions explicit list remains an **owner item**. No workflow file
was edited. The fork push's Quality run ID, every job conclusion (including the
self-hosted `macos-visual` job) and production layout-spec log evidence will be
reported in the worker handoff after the run completes; they are not claimed
before the push in this report commit.

Residual risks are unchanged:

- The error row pushes content below the toolbar, even though the name and actions
  themselves remain fixed.
- **Save failed · Retry** remains the status text during an another-tab conflict,
  where the actual Retry button is intentionally absent.
- The toolbar reflow root cause is **proven locally on macOS** and **inferred for
  the original Linux CI failure**. Passing Linux checks does not substitute for
  the missing original Linux event/geometry trace.

The integration owner retains cold review, harness handoff bookkeeping, vault
updates and final acceptance. This implementation worker launched no delegates.
Protected `.github/**`, `docs/landing/STATUS.md`, `docs/landing/GRAPH.md` and the
untracked capture folder were left alone. No upstream operation, assertion
weakening, debounce/status suppression, amend, force-push or raw-log commit was
performed. The only binary changes are the eight reviewed toolbar baselines.

### Final CI stop — NOT ACCEPTED

**STOP.** The second Quality run on pushed HEAD `57978a4`,
[48494438703](https://github.com/sscommander79/op-patchstudio/actions/runs/48494438703),
completed with **failure**. The repeated-verification-failure stop condition has
fired. No further repair, test run or CI rerun follows this record. The final
source remains `dc0d9db`; later changes are reports only.

| Job | Final conclusion |
| --- | --- |
| quality-and-chromium | failure |
| macos-visual | success |
| browser-regressions (firefox, firefox) | success |
| browser-regressions (webkit, webkit) | success |
| browser-regressions (Mobile Chrome, chromium) | success |
| browser-regressions (Mobile Safari, webkit) | success |
| scheduled-browser-matrix | skipped (push event) |

The main job's production suite finished **383 passed / 1 failed / 1 flaky**
(13.8 minutes). Its later storage-integration, stale-worker recovery and recording
steps were skipped because that suite failed; they are not claimed verified by
this final CI run.

1. `tests/e2e/studio-design-contract.spec.ts:411`, desktop drum workbench at
   **1024px**, still reports toolbar height **81.1875px** in Linux Chromium
   against the unchanged **<=64px** assertion. It fails on the initial attempt
   and both configured CI retries. The same compact-height contract passes in
   the final Firefox and WebKit CI jobs and in the local focused run. The reason
   for this Chromium/local difference has not been established. The assertion
   is retained; no replacement assertion text is proposed.
2. `tests/e2e/toolbar-layout-stability.spec.ts:69`, **drum editor 834px/200%**,
   expects **Unsaved changes** in the atomic geometry result but receives
   **Saving…**. It passes on configured retry #1 and is reported as flaky;
   `failOnFlakyTests` remains enabled. The normal status assertion and the
   geometry-result status assertion are unchanged.

The layout spec demonstrably ran in `quality-and-chromium`: log entries from
**07:32:06.828Z** (drum editor 390px/100%) through **07:34:37.474Z**
(multisample file actions 1665px/200%) contain **96 successful completion lines**,
but one is the retry above. Therefore this is **95 first-attempt passes plus one
flaky case**, not a clean 96/96 CI pass. The local final-source matrix remains
96/96 per project with zero retries; it must not be substituted for the CI result.

`macos-visual` ran on **opps-visual-mac**, fetched `57978a4`, and passed **12/12**
(40.8s) with the updated baselines. All four final browser-regression jobs are
successful. The earlier Mobile Chrome dependency-install failure did not recur.

The integration owner owns escalation and disposition of these two remaining
Linux Chromium failures. No assertion was weakened, no third repair attempted,
and no additional workflow run requested. This stop checkpoint is committed
locally only; pushing it would launch another Quality run after the stop.


## Round 13

### Authority, Linux artifact diagnosis and layout repair

The integration owner authorized this new round after the preserved Round-12
stop. Starting HEAD is `bed20a8`; that local-only report commit is included in
this round's fork push. The scope remains the two failures from Quality run
[48494438703](https://github.com/sscommander79/op-patchstudio/actions/runs/48494438703).

Downloaded that run's artifacts into scratch with `gh run download 48494438703
-R sscommander79/op-patchstudio`. Opened the failing 1024px Chromium test's
`trace.zip` and its final screencast frame. The trace confirms **81.1875px**
against the unchanged **<=64px** limit. Its DOM and screenshot show that
**Instrument name wraps above the input**; the four actions remain on one row.

The screencast is stored at half resolution (512x450 for a 1024x900 viewport),
so the following Linux widths are pixel measurements, approximately +/-2 CSS
px, not invented DOM precision:

| Linux Chromium region at 1024px | Width / observation |
| --- | --- |
| Toolbar outer box | 990px, x=17 to 1007 |
| Inner grid/container | 958px, x=33 to 991 |
| Name group | about 376px; input occupies that width on a second line |
| Name label | about 110px; label + 9.6px gap + 260px input needs about 379px |
| Status track | 144px (9rem), x about 420 to 564 |
| Actions | about 416px, x about 575 to 991; no action wrapping |
| Grid gaps | 11.2px each, from the captured CSS |

For comparison, live macOS Chromium at the starting source measures a
384.53125px name group and 407.09375px actions inside the same 958px grid;
label width is 109.6875px. The slightly wider Linux action group consumes the
few remaining pixels and forces the name flex wrap. This explains the platform
failure rather than assuming that the status itself wraps.

For containers above 52rem through 64rem, changed only the status track from
9rem to `minmax(0, 6rem)`. It reserves 96px at normal text size and returns 48px
to the name group. Its size remains independent of status text, and overflow
still uses the existing ellipsis. Wider toolbars, narrow stacks and Transfer's
separate actions row keep their existing rules. No autosave application code
changed.

Added a compact-contract geometry attachment and an additional assertion that
the name group has **at least 10% spare width** above label + gap + the usable
260px input minimum. The original <=64px height assertion is unchanged.
Before the CSS repair, the new check fails locally as intended: 384.53125px
available versus 417.21625px required with the margin. After repair the expected
name allocation at the captured Linux width is about 424px, over 11% spare
width above the approximately 379px minimum; fresh CI must verify the real DOM.
The intentional red check is reproduction evidence, not a failed final gate.

### Test procedure: deterministic idle, unchanged assertions

Layout and slack-contract fix: **`b1ae29e`**. The procedure/report change is a
separate following commit whose message records the old and new steps.

Old steps: release startup checking, wait for Ready to edit, hold IndexedDB
transaction completion, fill the name, then observe Unsaved changes and measure
it in a separate browser evaluation. The real 100ms autosave timer could fire
between those two checks. Holding transaction completion preserves Saving,
which is already too late to preserve idle.

New steps: install Playwright's browser clock before navigation, let startup run
normally, and pause it after Ready to edit and before filling the name. Keep the
existing IndexedDB completion hold, fill and perform both unchanged Unsaved
changes assertions (including atomic status/geometry), then resume normal clock
progression before the existing Saving / saved / error / Retry / conflict checks.
The pause target is one minute ahead to ensure a future clock target; it is not
a wall-clock wait or a changed application debounce. No application timer,
configured test timeout, retry policy or assertion was edited.

Clock behavior was checked against the official Playwright 1.63.0
[Clock reference](https://github.com/microsoft/playwright/blob/v1.63.0/docs/src/api/class-clock.md)
through Context7. This controls native browser time only; storage continues to
use the existing production IndexedDB seam.

Focused production Chromium case `drum: editor 834px 200%` passed once, then
**30/30** with `--repeat-each=30 --workers=2 --retries=0`, **33.30s**, zero
failures/skips/flaky results. The repeat run used the Round-7 eight-`yes` CPU
contention recipe. A Python wrapper terminated and waited for all eight processes
in `finally`; none remained afterwards. A first selection command anchored the
grep before Playwright's filename prefix and selected no tests; it was corrected
before this passing focused run. It is not counted as test evidence.

### Local verification

All final checks use zero retries. Raw logs, downloaded artifacts and JSON
reports remain in scratch; no absolute home paths are added.

- Production layout matrix: `PLAYWRIGHT_PRODUCTION=1 npx playwright test
  tests/e2e/toolbar-layout-stability.spec.ts --workers=2 --retries=0 --reporter=json`:
  **480/480 PASS**, 317.39s, zero failures/skips/flaky results. Chromium,
  Firefox, WebKit, Mobile Chrome and Mobile Safari each passed **96/96**.
  All 480 geometry attachments were checked; maximum absolute name/control
  movement or resize was **0.0001220703125 CSS px**, below the unchanged 0.5px
  limit.
- Full production `studio-design-contract.spec.ts`, Chromium + Firefox + WebKit,
  `--workers=2 --retries=0 --reporter=json`: **36/36 PASS**, 15.49s,
  **12/12 per project**, no skips/flaky results. Both desktop compact-height
  cases pass in all three engines. At 1024px the name allocations are
  432.53125px / 432.46667px / 431.734375px, with **14.04% / 14.08% / 13.06%**
  spare name width respectively. Each status track is exactly 96px.
- `npm run pre-commit`: **PASS**, exit 0; TypeScript, ESLint, **156 files /
  1,615 tests** (16.61s), production build and PWA verification.
- `npm run test:visual -- --update-snapshots=none`: **12/12 PASS**, 38.4s.
  **Updated baselines: none.** The change affects only the intermediate container
  range; approved 1440px and 390px screenshots remain unchanged.

- Full unchanged Mobile Chrome settings audit, dev mode:
  `npx playwright test tests/e2e/settings-control-audit.spec.ts
  --project="Mobile Chrome" --repeat-each=30 --workers=2 --retries=0
  --reporter=json`: **180/180 PASS**, 170.59s, no skips/failures/flaky results.
  Includes all 30 drum and 30 multisample keyboard/Undo repetitions.

### CI and integration ownership

The fork push will include the local Round-12 stop report and the two separate
Round-13 fixes. Quality conclusions and production layout-spec completion evidence
will be reported in the worker handoff after that run completes. No passing CI
claim is made before execution. At most one further diagnosable fix-and-push is
authorized; a second unclean run requires a stop.

The integration owner retains cold review, harness bookkeeping, vault updates
and final acceptance. This worker starts no delegates. Protected workflows,
STATUS, GRAPH, non-toolbar baselines and the untracked capture directory remain
untouched. No upstream operation, assertion weakening, app autosave suppression,
amend or force-push is authorized or performed.


## Round 14 — STOP before implementation

Attempt: `opps-landing-RN5a-14`. Starting and unchanged source HEAD:
`9492d9843f3441eb850af2f73c5bac26c319d4b4` on `harness/studio-landing`.
No application source, assertions, baselines or protected files were changed.
The report changes below remain uncommitted for the integration owner; no push
or new CI run was requested after finding the stop condition.

### Round-13 CI closure

Verified the fork's [Quality run 48499641641](https://github.com/sscommander79/op-patchstudio/actions/runs/48499641641)
with `gh run view 48499641641 -R sscommander79/op-patchstudio`.
Its head is `9492d98`, overall conclusion **success**. This closes the pending
CI statement in Round 13; it does not establish acceptance of the newly requested
Round-14 boundary tests.

| Job | Final conclusion |
| --- | --- |
| quality-and-chromium | success |
| macos-visual | success |
| browser-regressions (firefox, firefox) | success |
| browser-regressions (webkit, webkit) | success |
| browser-regressions (Mobile Chrome, chromium) | success |
| browser-regressions (Mobile Safari, webkit) | success |
| scheduled-browser-matrix | skipped (push event) |

### Measured constraint: the enlarged-text upper boundaries are unreachable

Measured the unchanged drum editor in local headless Chromium served by Vite,
with a 3000 x 900 viewport. Waited for `.studio-toolbar-main` and
`document.fonts.ready`, then applied `html { font-size: 100% !important; }` or
`200%`. All widths below are CSS pixels read from `getBoundingClientRect()`,
`clientWidth` and computed gaps, not screenshot estimates. Browser instances
and the temporary development server were closed afterwards.

| Metric | 100% text (16px root) | 200% text (32px root) |
| --- | ---: | ---: |
| Maximum toolbar content width | 1434 | 1370 |
| Instrument-name label | 109.6875 | 219.359375 |
| Label/input gap | 9.6 | 19.2 |
| Input minimum used in row budget | 260 | 260 |
| Each grid column gap | 11.2 | 22.4 |
| Intrinsic editor actions group | 407.09375 | 809.140625 |
| Proposed compact 6rem status track | 96 | 192 |
| Name requirement, including 10% slack | 417.21625 | 548.4153125 |
| Total row budget with that slack | 942.71 | 1594.3559375 |
| Row budget divided by root font | 58.919375rem | 49.823623rem |

Arithmetic at 100%:
`(109.6875 + 9.6 + 260) * 1.1 + 96 + 2 * 11.2 + 407.09375 = 942.71px`.
At 200%:
`(219.359375 + 19.2 + 260) * 1.1 + 192 + 2 * 22.4 + 809.140625 = 1594.3559375px`.
A conservative whole-rem candidate from these two measurements is **60rem**
(960px / 1920px). This is a derivation candidate, not an implemented threshold
or a claim of Linux acceptance.

The existing `.studio-content { max-width: 1500px; padding: 1rem; }` and
`.studio-shell .studio-toolbar { padding: .45rem 1rem; }`, plus the shell's
2px border, cap the toolbar content at `1500 - 4 * rootFontSize - 2`:
**1434px at 100%, 1370px at 200%**. Thus at 200%, the real maximum is only
**42.8125rem**. Neither side of the existing 52rem (1664px) / 64rem (2048px)
boundaries, nor a derived 60rem (1920px) lower one-row boundary, can be reached
by resizing the viewport. Even the 1594.3559375px content-derived minimum with
slack exceeds the actual 1370px maximum. The live enlarged-text one-row band
therefore has no reachable width.

A runtime-offset resize cannot solve this: at the measured 3000px viewport,
`window.innerWidth - main.clientWidth` is **1630px at 200%**. Increasing the
viewport with that offset leaves `main.clientWidth` at 1370px. A test asserting
it landed at 60rem +/-1 or 64rem +/-1 must fail unless page constraints are
changed or test-only CSS removes the real production width limit. No such
workaround was applied.

### Independent height conflict at 200%

The unchanged enlarged-text input is **56.390625px tall**, the actions group is
**55.296875px**, and toolbar block padding is **14.4px per side**, with a 1px
bottom border. Even if the row could fit horizontally, its current input alone
requires `56.390625 + 2 * 14.4 + 1 = 86.190625px` of toolbar height, exceeding
the requested **<=64px at the lower one-row edge at 200%**. The 64px assertion
in the existing design contract applies at normal text size; no assertion was
changed or removed.

These observations trigger the supplied stop rules: the live code contradicts
the requested reachable enlarged-text boundary checks, and there is no usable
one-row band at 200%. Work stopped before implementation rather than silently
changing page width, enlarged control metrics, an existing assertion or the
required boundary-side assertion.

### Disposition needed from the integration owner

Recommended: retain the production page width limit and the naturally taller,
stacked 200% layout. Authorize 200% tests to assert that upper one-row boundaries
are unreachable and actions stay on a separate row, while retaining real +/-1px
boundary tests and the <=64px row contract at 100%. A separate test fixture that
removes the page cap could exercise enlarged-text CSS transitions, but would
need explicit approval and must not be represented as the production layout.
Alternatively, authorize a larger layout change that makes those production
container widths reachable and specifies enlarged-text height expectations.
No choice was inferred on the owner's behalf.

### Other requested items and verification state

- Corrected Round 12's phone-height explanation above: the **+27px** comes from
  the 260px input minimum making the name label wrap.
- Transfer's earlier caption change is already documented in Round 12: the
  selected instrument/name has a dedicated single line with ellipsis so editing
  the echoed name cannot change the caption height. It remains unchanged.
- Checked Vite config/package metadata: no explicit `build.target` or
  browserslist override. Installed Vite 7.3.6 resolves its default target to
  Chrome 107, Edge 107, Firefox 104 and **Safari 16**, so Safari below 16.4 is
  in the build target. Any resumed implementation must use min/max equivalents
  for touched range-syntax queries as requested. No CSS query was touched in
  this report-only stopped attempt.
- Browser-clock cleanup and dead CSS removal: skipped because source/test
  implementation stopped before changes.
- Lint, Vitest, build, repeated Chromium/Mobile Chrome suites, full production
  suite and a new Quality run: **NOT RUN in Round 14**, because implementation
  stopped on the measured contract conflict. No test counts are claimed for
  this attempt. Round-13 results remain historical evidence for 9492d98.
- Commits pushed in Round 14: **none**. Only this report is modified, uncommitted.
  Existing untracked capture output was preserved. Cold review, harness/vault
  bookkeeping, disposition and final acceptance remain with the integration owner.


## Round 15 — implemented candidate; STOP on unchanged 1024px contract

Attempt: `opps-landing-RN5a-15`. The integration owner accepted Round 14's
recommended disposition: keep the 1500px page maximum and existing padding;
use **60rem** for the one-row threshold; keep 200% text stacked; test only
reachable enlarged-text boundaries and prove the production width cap.
This supersedes the Round-14 blocking disposition without discarding its
measurements. Source base remains `9492d98`.

### Candidate implementation

- Below 60rem, editor actions have their own row. From 60rem through 64rem,
  the editor uses the three-column row with its fixed 6rem status track. At
  exactly 60rem the later compact query wins, consistently with min-width.
  Transfer retains its dedicated actions row and full visible status sentence.
- The existing status region contains the full sentence exactly once. In the
  compact band its full-text span is visually clipped; an empty aria-hidden
  span renders the short label via CSS `content: attr(data-label)`. Its DOM
  text remains empty, preserving all existing full-text assertions. There is
  no additional live region or duplicate accessible announcement in the new
  boundary ARIA snapshots.
- Mappings: Checking saved work… -> Checking…; Saving… -> Saving…;
  Saved in this browser -> Saved; Unsaved changes -> Unsaved;
  Ready to edit -> Ready; Save failed · Retry -> Save failed. Unknown future
  labels retain their full text. The separate error alert is unchanged,
  including another-tab conflicts and Retry behavior.
- Removed the superseded 52rem query and its desktop-media wrapper. All touched
  toolbar queries use min-width/max-width syntax, including the existing 32rem,
  12rem and phone rules, for the installed Safari 16 build target.
- The original layout spec's clock pause now uses browser `Date.now()`.
  No existing assertion was changed, removed or weakened.

The derivation remains Round 14's arithmetic: 942.71px with 10% name slack at
100%, or 58.919375rem; 1594.3559375px at 200%, or 49.823623rem. The explicitly
accepted conservative threshold is 60rem (960px / 1920px). At 200%, the 1370px
production maximum remains below that threshold, so no <=64px height assertion
is added for enlarged text.

### Added tests and first failing reproduction

Before source changes, the new real-container **60rem - 1px at 100%** test
failed as intended: actions y=177.5625 while the name ended at y=216.5625.
This demonstrates the prior one-row layout below the accepted threshold.
It is intentional red-test evidence, not a second final-verification failure.

Added 52 cases per project: drum/multisample and editor/Transfer, at real
container +/-1px around 12rem, 32rem, 60rem and 64rem at 100%, around 12rem
and 32rem at 200%, plus the maximum reachable enlarged-text width for each
route. Runtime offset measurement sets the viewport; each test asserts the
actual container width and breakpoint side. Checks cover name minimum,
non-overlap, action rows, compact height, short-label fit and the full-text
ARIA snapshot. Maximum-width tests compare 3000px and 4000px viewports to
prove that the container stopped growing below 60rem.

Also added two real-save-state compact-band tests at the inclusive 60rem and
64rem boundaries; they cover checking, ready, unsaved, saving, saved, quota
failure, Retry and another-tab conflict. **Those two tests have not yet run**:
the required combined verification was stopped before reaching them.
A seven-case unit test covers every compact mapping and unknown-label fallback.

### Fresh verification and stop

| Command / selection | Result |
| --- | --- |
| `npm run lint` | PASS, exit 0 |
| `npm run test` | PASS, 157 files / 1622 tests, 32.67s |
| `npm run build` | PASS, exit 0; build 9.85s; PWA verification: 89 unique URLs / 10 revisioned stable assets |
| Focused mapping + existing toolbar component Vitest files | PASS, 2 files / 18 tests, 2.35s |
| Chromium real-container boundaries / maximum-width cases, 2 workers, zero retries | PASS, 52/52, 12.5s |
| `npm run test:visual -- --update-snapshots=none` | PASS, 12/12, 39.6s; no baseline changes |
| Required combined layout + design-contract, Chromium + Mobile Chrome, repeat-each=3, 2 workers, zero retries | STOPPED: 33 passed / 1 failed / 2 interrupted / 936 not run, 27.6s |
| Full production Chromium suite | NOT RUN after stop |
| New fork CI run | NOT REQUESTED; no push |
| `git diff --check` | PASS |

The combined command failed the **unchanged** assertion in
`tests/e2e/studio-design-contract.spec.ts:411`, the 1024px desktop drum test:
**100.5625px measured**, expected **<=64px**. At 1024px viewport, the toolbar
container is 958px (1024 - 66). The accepted 60rem/960px boundary therefore
requires stacked actions there. The old compact-at-1024px assertion and the
new fixed threshold cannot both hold with the explicitly preserved page padding.

Stopped the repeated run with SIGINT after the first reported contract failure;
no second attempt or repair was made. The two in-flight layout cases were
interrupted by that stop, not classified as independent application failures.
The original design-contract spec and every existing assertion remain untouched.
This triggers the explicit stop condition: an existing assertion would need to
change, or the newly pinned 60rem threshold/preserved padding would need a new
disposition. No special-case CSS, test setup workaround or lower threshold was
substituted.

### Adjacent status truncation, as requested

The completed original drum-editor 390px / 200% case records the full
**Saved in this browser** span as **298px text width versus 292px available**.
It retains the full sentence in the DOM/live region, but this branch introduced
the nowrap/ellipsis span rule that causes the 6px visual truncation. No short
label was introduced on that stacked phone layout. The lead deferred the issue
pending owner acceptance; Round 18 records the owner's two-line decision and fix.

### Handoff state

All candidate changes are **uncommitted**. No Round-15 commit, fork push or new
CI acceptance is claimed. The six active jobs of historical run 48499641641 at
9492d98 remain green as recorded above; they do not cover this candidate.
The untracked capture folder, protected files and visual PNGs were preserved.
Only the allowed report, toolbar component/helper, toolbar CSS, layout spec and
new unit test changed. Cold review and harness/vault bookkeeping remain with
the integration owner.

The next disposition is narrow: resolve the 1024px/958px compact assertion
against the pinned 60rem/960px boundary. Resume implementation verification only
after the integration owner supplies that disposition. Full production checks,
Mobile Chrome repeated completion, compact save-state tests, push and fresh CI
are still required afterwards.


## Round 16 — 59.75rem fit threshold and verification

Attempt: `opps-landing-RN5a-16`. The integration owner retained the original
1024px compact-height assertion and clarified that the 60rem value was a
conservative rounding choice, not an independent requirement. Authorized range:
measured 942.71px requirement plus at least 4px margin, strictly below the
958px container at that existing contract's viewport. Round-14/15 stops and
measurements are preserved above; this disposition enables their continuation.

### Final threshold: 59.75rem (956px at 100%, 1912px at 200%)

Selected 59.75rem rather than 59.5rem to retain more allowance for Linux font
metrics while still respecting the 1024px contract. At the measured macOS
100% metrics:

- Name minimum: `109.6875 label + 9.6 gap + 260 input = 379.2875px`.
- Name with 10% slack: `379.2875 * 1.1 = 417.21625px`.
- Total: `417.21625 + 96 status + 2 * 11.2 grid gaps + 407.09375 actions
  = 942.71px`.
- Chosen threshold: `59.75 * 16 = 956px`; margin above that total is
  **13.29px**, exceeding the required 4px. It is **2px below** the 958px
  container reached at the unchanged 1024px viewport.
- At exactly 956px, the name track is
  `956 - 96 - 22.4 - 407.09375 = 430.50625px` before grid rounding,
  about **13.50% slack** over 379.2875px. The inclusive-edge real-save-state
  tests assert at least 10% directly.

Linux re-check: Round 13's captured Linux screenshot estimates the label at
about 110px (about **0.3125px wider** than macOS) and the actions at about
416px (about **8.90625px wider**). Applying these estimates:
`(110 + 9.6 + 260) * 1.1 + 96 + 22.4 + 416 = 951.96px`, leaving about
**4.04px** below 956px. These are estimates from the previously captured
Linux frame, with approximately +/-2px image-measurement uncertainty; they
are not a claim of fresh exact Linux DOM measurements. The older green
48499641641 run has no retained Chromium geometry artifact; its Mobile Chrome
artifact contains slicer screenshots, not toolbar metrics. **Closed:** Quality
run 48666672097, attempt 3, established the Linux fit and at-least-10% slack
at 957px and 958px, as detailed in the CI closure below.

At 200%, 59.75rem is 1912px, above the measured 1370px production container
maximum. The toolbar remains stacked, the page cap/padding stay unchanged,
and the 200% tests assert the unreachable boundary instead of imposing a 64px
height limit.

### Implementation and test scope

The Round-15 candidate's toolbar behavior remains; only its derived threshold
changes to **59.75rem**, and compact visible status labels apply on
**[59.75rem, 64rem]** for the one-row editor. Below it, above 64rem, and in
Transfer's separate-actions layout, the visible sentence remains full length.
The accessible sentence is retained once in the same status live region.
All touched queries use min-width/max-width syntax. The obsolete 52rem query
and desktop wrapper were removed. The existing browser-clock procedure now
uses browser time, and the mapping helper has seven unit cases. The reported
390px/200% status ellipsis was **introduced by this branch**, and remained
unchanged in this round by **lead disposition, pending owner acceptance**.
Round 18 supersedes that disposition with the owner's two-line decision.

New tests use the final threshold at both +/-1px and its inclusive edge,
with runtime offset measurement and explicit actual container-side checks.
The at-least-10% name-slack check is scoped to the lower one-row edge as
required. Wider-band/full-sentence checks retain compact height, input minimum,
row alignment and non-overlap checks. Original layout assertions and the
entire design-contract spec remain unchanged; a TypeScript-AST comparison
confirmed all 14 original direct `expect` calls in the layout spec match the
base in order. No absolute home paths were added to any scoped file.

An intentional red check at the new 59.75rem+1px lower edge failed against the
Round-15 60rem CSS, showing a 46.1875px vertical action/name-center difference.
After updating the query, all 55 focused Chromium cases passed, including the
unchanged 1024px compact contract and the inclusive compact save-state tests.
At 957px measured container width, both editor routes report **431.53125px**
name width, **312.25px** input, **13.774%** name slack, and **55.375px** toolbar
height. The 12 macOS visual checks pass without baseline updates.

An initial repeated run was intentionally interrupted (142 passed, 2 interrupted,
828 not run, no completed failures) while refining the new threshold-slack check
to its required lower-edge scope. A fresh complete run is the required evidence;
this interrupted run is not counted as a stability pass. No base assertion was
changed during that refinement.

### Final local verification

All commands completed with exit 0 on the final application source; no retries
were used in the local Playwright runs. The original assertions remain intact.
The only later edits are this evidence record.

| Command | Fresh result |
| --- | --- |
| `npm run lint` | PASS; repeated after final new-test refinement, exit 0 |
| `npm run test` | PASS: **157 files / 1622 tests**, 29.05s |
| `npm run build` | PASS: TypeScript, Vite and PWA verification; **89 unique precache URLs / 10 revisioned stable public assets** |
| `npx playwright test tests/e2e/toolbar-layout-stability.spec.ts tests/e2e/studio-design-contract.spec.ts --project=chromium --project="Mobile Chrome" --repeat-each=3 --workers=2 --retries=0 --reporter=list,json` | PASS: **951 passed / 21 skipped**, 426.213s; zero failures/flaky results |
| `npm run test:e2e:production -- --project=chromium --workers=2 --retries=0 --reporter=list,json` | PASS: **439 passed / 6 skipped**, 317.855s; zero failures/flaky results |
| `npm run test:visual -- --update-snapshots=none` | PASS: **12/12**, 38.9s; no baseline changes |
| `git diff --check` and scoped home-path scan | PASS |

The three repeated focused runs give Chromium **486 passed** and Mobile Chrome
**465 passed / 21 skipped**. The 21 skips are the existing seven desktop-only
design-contract cases per Mobile Chrome repetition. All **900 toolbar cases**
(150 per project per repetition) passed. The 576 original save-state geometry
attachments show **0px maximum absolute name/control movement or resize**.
Every new lower-edge sample measures 957px container width, 55.375px toolbar
height and at least 13.774% name slack. Both inclusive-edge compact save-state
tests also pass on all three repetitions of both projects.

The full production suite's six skips are its existing explicit synthetic
audio/MIDI-device cases: one exact-range capture, four guided hardware paths,
and the stem worklet capture/ZIP case. The dedicated synthetic recording checks
remain in the unchanged fork Quality workflow; the broad local command does
not claim those six device-gated cases ran.

Raw command logs and JSON reports are in scratch under the `rn5a-16` prefix.
The existing Sass deprecation and Vite chunk-size notices did not fail lint,
unit tests, build or browser checks. No application dependency/configuration,
page width/padding, storage state machine or baseline was changed.

### Fork CI and integration handoff

This is the pre-push evidence record. The authorized push contains exactly the
six scoped files listed below, including the preserved Round-14/15 stop records.
A fresh Quality run on that pushed commit must finish successfully; its run id,
per-job conclusions and exact head will be supplied in the worker handoff after
completion, rather than claiming CI success before execution.

- `src/components/common/ProjectToolbar.tsx`
- `src/components/common/toolbarSaveStatus.ts`
- `src/styles/studio.css`
- `tests/e2e/toolbar-layout-stability.spec.ts`
- `src/test/toolbarSaveStatus.test.ts`
- `docs/landing/R-N5a-report.md`

The pre-existing untracked capture output is not staged. The required full
production suite writes screenshots directly into that existing directory,
so its generated capture files were refreshed by the test run. No snapshot of
its old untracked contents was taken; their previous bytes cannot be verified
or restored from Git. The same suite refreshed five tracked library/collection
screenshots outside the delivery scope; those known test-generated changes were
restored to their initially clean HEAD versions. Visual baseline PNGs were not
changed. No output files are included in the commit. No upstream action,
main-branch commit, force-push, protected-file or baseline edit is authorized
or performed. The integration owner retains cold review, harness/vault
bookkeeping and acceptance; this implementation worker starts no delegates.


### Round-16 CI closure — c6acd39

The pre-push CI gate recorded above is **closed** by
[Quality run 48666672097](https://github.com/sscommander79/op-patchstudio/actions/runs/48666672097),
head `c6acd397b9fe2465a8bd45e31f6d349069586171`, final conclusion **success**.
The source did not change between these attempts; failed executions remain in
the run history and are not substituted with local results.

| Attempt | Main job result and cause |
| --- | --- |
| 1 | Failed before browser tests: `playwright install --with-deps chromium` could not locate Ubuntu font packages, exit 100. Apt listed only Microsoft's index. Type checking, lint, 157 files / 1622 unit tests and build passed. The same Ubuntu image in Mobile Chrome successfully fetched the font packages from Ubuntu's archive. |
| 2 | Installer passed; production suite hit its 900s global limit. The GitHub step elapsed **902s** (23:10:16–23:25:18 UTC): **360 passed / 6 skipped / 79 not run**, no assertion failure reported. Unit tests took 109.85s versus 73.55s on attempt 1. Downstream storage/recovery/recording steps were skipped. |
| 3 | Main job passed: production **439 passed / 6 skipped**, **785s step duration** (23:30:13–23:43:18 UTC; test reporter 13.1m). Downstream storage integration **5 passed**, stale-worker recovery **1 passed**, guided/synthetic recording **5 passed**, stem recording **1 passed**. No source, timeout or assertion change was made for the reruns. |

| Job | Final conclusion |
| --- | --- |
| quality-and-chromium | success (attempt 3) |
| macos-visual | success |
| browser-regressions (firefox, firefox) | success |
| browser-regressions (webkit, webkit) | success |
| browser-regressions (Mobile Chrome, chromium) | success |
| browser-regressions (Mobile Safari, webkit) | success |
| scheduled-browser-matrix | skipped (push event) |

**Linux slack coverage:** `quality-and-chromium`, production step in job
149602140931, exercised the two 957px lower-edge tests and the unchanged
1024px-viewport design contract, whose measured container is 958px. These
assert >=10% name slack. It also passed the inclusive 956px compact save-state
slack checks and both maximum-width 200% checks. The other browser-regression
jobs ran their selected regression suites; they are not claimed to have run
these toolbar slack assertions. `macos-visual` covers baseline pixels, not Linux
font geometry.

## Round 17 — fixed pixel floors, stronger query tests, fewer navigations

Attempt: `opps-landing-RN5a-17`; source base `c6acd39`. Two cold reviews reported
zero blockers and the integration owner supplied the verified should-fix
findings. This round addresses F1–F4 and the specifically approved inexpensive
items. It leaves the workflow deadline, Firefox/WebKit pseudo-content check
policy and legacy 52rem viewport samples to the owner.

### Fit arithmetic and conditional layouts

The fixed 260px input minimum prevents a rem-only row threshold from scaling
safely below a 16px root. The actions also include 5 fixed pixels: two outer
borders and three 1px gaps. Using the same measured macOS metrics and 10% name
slack as Round 16, the nominal scaling budget for root size `r` in CSS pixels
(apart from subpixel glyph rounding) is:

- Name requirement: `260 + (109.6875 / 16 + 0.6) * r`.
- Compact row: `1.1 * name + 6r + 2 * 0.7r + 5 + ((407.09375 - 5) / 16) * r`
  = **`291 + 40.731875r`**.
- Full 11rem status row: compact requirement + `5r`
  = **`291 + 45.731875r`**.
- At r=16, these are **942.71px** and **1022.71px**. The compact floor stays
  **956px**, giving 13.29px margin above the 10%-slack budget. The full-status
  floor is **ceil(1022.71) = 1023px**. At a 16px root, the 64rem guard is 1024px,
  so the full row begins above that inclusive compact edge, keeping every
  existing 16px-root band assertion at the same width and state.
- At r=12, the budgets are **779.7825px** and **839.7825px**. Direct measurement
  gives 779.7278125px / 839.7278125px (label 82.265625px, gap 7.2px, actions
  306.515625px); the ~0.055px difference is glyph rounding. Both fixed floors
  conservatively cover these budgets; the 717–745px/768–805px failure windows
  now use the stacked actions layout.
- For r<=16, both budgets increase monotonically with r, so the floors cover
  their maximum at 16. For r>=16, the rem guards grow faster than the budgets:
  `59.75r - compact = 19.018125r - 291` (>=13.29px at 16), and
  `64r - full = 18.268125r - 291` (>=1.29px at 16).

The default row puts actions below name/status. The guarded one-row rules are:

- Compact lower edge **max(59.75rem, 956px)**.
- Compact upper edge **max(64rem, 1023px)**, inclusive. Nested Boolean conditions
  express the two upper alternatives with min/max terms, following the
  [CSS Containment 3 condition grammar](https://www.w3.org/TR/css-contain-3/#container-rule).
- Full 11rem row requires **both 64rem and 1023px**; the later compact rule wins
  at shared inclusive edges. Above the upper edge the full sentence is visible.
- At r=16, the compact band remains **956–1024px**, nonempty and unchanged.
  At r=12, it extends **956–1023px**, bridging the unsafe old 64rem transition.
  At r=32, the 1912px lower bound remains unreachable under the 1370px page cap,
  so 200% text stays stacked.

Short labels therefore require an actual one-row fit. The 956px floor also
keeps them outside every <=640px stacked phone layout, including very small
root fonts. Transfer retains its own actions row and full visible status.
All production uses of ProjectToolbar are within StudioShell; the default
stacked grid and explicit guarded one-row queries cover both call sites.
No page maximum, padding, save state machine or baseline was changed.

### Assertions retained; query effects now detectable

The original 96-case viewport matrix and all of its assertions remain. Its
comment now identifies the old 52rem-based values as preserved viewport samples,
not container edges. The unasserted `fullStatusWidth` instrumentation and the
reviewer-approved duplicated lower-edge bounding-box branch were removed.

The 52 separate boundary/maximum-width tests became **12 tests per project**:
one application load per workspace x editor/Transfer x 75%/100%/200%, followed by
resizing through the cases. All former rem +/-1px cases and 200% width-cap
assertions remain at their original widths and Checking state. New 956px and
1023px +/-1px cases, 75% roots, and an 8px-root phone regression are additive.
Every assertion carries its font/boundary/side context. The body still asserts
actual container width/side, input minimum, no overlap, row alignment, compact
height, lower-edge name slack, label visibility/fit, and full-text ARIA content.

New side-dependent checks assert status below the name at 32rem-1px, and on
its row at the unmasked 200% 32rem+1px edge. A comment explains that the phone
media rule masks both 32rem edges at 75%/100%. The 12rem checks require one
shared control x below and multiple x positions above. Every measured stacked
actions row explicitly requires hidden short labels. The 8px/62rem phone case
also checks the pixel floor prevents the old short-label/stacked mismatch.

The compact real-save-state tests now run all states at **both 956px and
1024px** for drum and multisample, adding <=0.5px name/input/control movement
checks against Checking. Coordinates include scroll offsets. These are **four**
application-load tests instead of two. Together, the added matrix uses **16 full
application navigations per project instead of 54**, a reduction of 38 (70.4%), with more edge coverage.
The original 96 page loads are deliberately retained.

Intentional red evidence before final verification:

- With c6acd39's CSS, the new 75% 59.75rem+1px case failed: actions y=225.8125,
  expected below the name/status bottom at 275.25px.
- Removing only the 12rem query made the new below-edge assertion fail with
  **2 action columns, expected 1**.
- Removing only the 32rem query made the 200% below-edge assertion fail:
  status y=355.09375, expected >=402.296875px.
- The prototype-key unit test failed against the prior helper, receiving the
  inherited `toString` function instead of the input sentence.

The mutation probes restore the exact CSS in `finally`; no mutated source is
part of final verification. These intentional red/mutation runs are regression
proof, not failed final gates.

### Typed labels and owner notes

`SaveStatusLabel` is the union of the six existing full sentences. The toolbar's
`saveStatus` is explicitly typed, and the mapping is
`Record<SaveStatusLabel, string>`, so adding a sentence requires a corresponding
short label. An own-property check preserves the prior untyped future-label
fallback without resolving Object.prototype keys. The existing future-label
assertion remains, with an expected compile error for its out-of-contract call;
a new prototype-key case is additive.

The mappings **Ready to edit -> Ready** and **Save failed · Retry -> Save failed**
are **pending owner confirmation**; they remain as previously implemented while
the lead takes them to the owner. The owner-listed four labels are unchanged.
The 390px/200% Saved sentence truncation (298px text / 292px available) is a
**branch-introduced regression deferred by the lead, pending owner acceptance**
at this round. Round 18 implements the owner's subsequent two-line decision.

The 1024px-viewport compact contract has only **2px headroom** at a 16px root:
958px content versus the 956px floor. It assumes overlay scrollbars. A classic
15–17px scrollbar leaves approximately 943–941px content, below the floor;
stacking is the correct fallback. The existing assertion was not changed to
claim otherwise.

### Verification and CI closure

Focused Chromium checks passed **17/17**, 8.6s, including the unchanged 1024px
contract. Focused unit/component checks passed **19/19**. The full local checks and new run's
per-attempt/job closure are recorded below; both gates are now closed.


### Font-readiness procedure correction during verification

The first repeated run was stopped after one original drum-editor 1280px/100%
case failed the unchanged <=0.5px geometry limit. It recorded 476 completed
passes, one failure, two interrupted cases, seven existing skips and 258 not
run. The Checking baseline had Undo x=830.140625 and input width=478.484375;
Ready had Undo x=840.90625 and input width=489.25, a **10.765625px** change.

A separate browser probe held IndexedDB in Checking throughout and delayed
font requests. With `document.fonts.status=loading`, the NimbusSansL action
track was **417.859375px**, input **478.484375px**. Releasing only the fonts
and awaiting `document.fonts.ready`, still in Checking, yielded **407.09375px**
and **489.25px**. This reproduces the exact failure without a save-state change.

The original matrix now waits for fonts after rendering the toolbar and opening
Project, before its Checking geometry baseline. New matrix/state checks also
wait after observing the rendered Checking region. Native storage holds, every
width/state, clock procedure and the <=0.5px assertion remain unchanged. Global
font loading behavior was not changed. The final repeated run is separate from
this failed/interrupted one; its counts will be recorded after it completes.
A TypeScript-AST comparison confirms all **14 original direct expect calls**
in the viewport matrix still match c6acd39 in order.


### Final repeated focused evidence

The font-settled repeated command completed with zero retries, failures or
flaky results: **723 passed / 21 existing desktop-only skips**, **395.806s**.
Chromium passed **372**, Mobile Chrome **351**, with its original seven desktop
skips per repetition. All original 96-case save-state matrices remain.
A comparison of the old/new JSON attachments confirms all **288** former
boundary-side samples and **24** maximum-width samples (including all project
repetitions) remain at the same measured widths. The consolidated run adds
coverage for **768 boundary samples** in total. Measured font/root pairs are
75%/12px, 100%/16px and 200%/32px.

All **576 original** save-state geometry attachments and **24 compact-edge**
state matrices show **0px maximum movement or resize** for the checked name,
input and action controls. The added compact checks use the original <=0.5px
limit; they do not introduce a different tolerance.

`npm run lint` passes (including after the font-readiness procedure change).
`npm run test` passes **157 files / 1623 tests**, 36.93s. Build and PWA
verification pass (**89 unique URLs / 10 revisioned stable public assets**).
`npm run test:visual -- --update-snapshots=none` passes **12/12**, 45.6s,
with no baseline changes. Full production completed: **401 passed / 6 existing device skips**, zero
failures/flaky results, **320.709s**, two workers and zero retries. This is
+2.854s (about 0.9%) versus Round 16's local 317.855s. The focused run improved
from 426.213s to 395.806s, but these single whole-suite runs do not establish a
production speedup. The procedural requirement is met by reducing full
application navigations from 54 to 16 while retaining every prior boundary
sample and adding the requested coverage. The measured source CI production step was **853s**, recorded in the closure
below; no workflow limit was changed.

The six production skips are the unchanged synthetic-device-gated tests;
CI's dedicated recording steps still cover those paths. Before verification,
all 62 existing output files were snapshotted. Afterwards, 36 changed files
were restored and **all 62 original SHA-256 hashes matched**. New test captures
were retained privately in scratch; no output file is staged or committed.
This preserves the pre-Round-17 artifacts, without claiming recovery of any
pre-Round-16 bytes already described in the historical record.

### Source validation push

This record is written before the Round-17 source push. The new run's exact
head, per-attempt causes, production duration and final per-job results will
be added in a report-only closure commit after source CI completes. That
follow-up head will also receive unchanged Quality verification. The source
candidate stays frozen while CI runs. Cold review, harness/vault bookkeeping
and final acceptance remain with the integration owner.


### Round-17 source CI closure — 6041b3b

[Quality run 48681711337](https://github.com/sscommander79/op-patchstudio/actions/runs/48681711337)
completed successfully at **6041b3b652d6abc8217674004bf3df6933cb09b9**.

| Attempt | Result / cause |
| --- | --- |
| 1 | **Success on all six active jobs.** No rerun and no failure cause. Main production: **401 passed / 6 existing device skips**, reporter 14.2m. GitHub step duration **853s**, 00:30:38–00:44:51 UTC on 2026-12-11. Type checking, lint, **157 files / 1623 unit tests** (81.83s), build and PWA verification passed. Storage integration **5 passed**, stale-worker recovery **1 passed**, synthetic recording/guided multisampling **5 passed**, and stem recording **1 passed**. |

| Job | Final conclusion |
| --- | --- |
| browser-regressions (webkit, webkit) | success |
| browser-regressions (firefox, firefox) | success |
| browser-regressions (Mobile Chrome, chromium) | success |
| browser-regressions (Mobile Safari, webkit) | success |
| macos-visual | success |
| quality-and-chromium | success |
| scheduled-browser-matrix | skipped (push event) |

**Linux coverage:** production job 149634001506 passed all four 75% root
matrix tests, all four 956px/1024px compact real-save-state geometry tests,
and the consolidated 100%/200% matrices. Those include the 957px lower-edge
slack assertions, the unchanged 958px-container/1024px-viewport slack contract,
the 12rem/32rem side-dependent effects, both fixed pixel floors, and hidden
short labels in measured stacked layouts. No threshold or assertion was
changed after local verification. `macos-visual` passed with unchanged baselines.

**Time-budget outcome:** fewer full application loads and complete retained
assertion coverage are verified. A whole-suite wall-time improvement is **not**
verified: local production was **320.709s** versus **317.855s** previously, and
source CI was **853s** versus the prior passing **785s** step. The latter leaves
approximately **47s** under the unchanged 900s limit. Different runner timings
and the added root/geometry coverage prevent attributing this single-run delta
to consolidation alone. The timeout value and any broader suite/runner budget
change remain owner items. No run was repeated to select a faster sample.

### Report-only follow-up

This closure is committed separately after the source run has finished. It
changes only this report; application source and tests remain those verified
at 6041b3b. The report-only pushed head receives the same unchanged Quality
workflow. Its run id, attempt count, job results and production duration are
supplied in the worker handoff after completion, without recursively creating
another report commit for that report-only validation. Source-validation and
prior-round CI closure are complete above. Final cold review, harness/vault
bookkeeping, mapping confirmations and acceptance remain with the integration
owner.


## Round 18 — full-row margin, two-line status, and CI split

Attempt `opps-landing-RN5a-18` starts at `6e37eed`. The owner accepted a full-row
floor of **65rem AND 1040px**, with compact labels through
**max(65rem, 1040px)** inclusive. The lower compact floor stays
**59.75rem AND 956px**.

### Floor arithmetic and preserved contracts

At a 16px root the conservative Linux dimensions are a 110px name label,
9.6px name gap, fixed 260px input, 418px actions (the larger end of the measured
416–418px Linux range, versus 407.09375px on macOS), two 11.2px column gaps,
and an 11rem = 176px full-status track:

`1.1 * (110 + 9.6 + 260) + 418 + 2 * 11.2 + 176 = 1033.96px`.

The compact Linux budget is 80px less, **953.96px**, below its unchanged
956px floor. The 1040px full-row floor adds **6.04px**, exceeding the required 4px. Its matching
65rem guard scales with larger roots; the px guard covers smaller roots.
With the fixed input allowance and action borders separated, the conservative
budget is `291 + 46.435 * rootFont` px. Below 16px, the 1040px floor bounds
that budget; at and above 16px, `65 * rootFont - budget` starts at 6.04px
and increases. The old 1023px floor had insufficient Linux name slack. The 1024px viewport
contract remains compact: **958px container >= 956px**, retaining its 2px
headroom with overlay scrollbars. Classic scrollbars correctly cause stacking.
The 1440px viewport still uses the full row and retains the <=64px contract.
At 200% the maximum reachable 1370px container remains below the 1912px lower
rem floor, so actions remain stacked.

Every one-row sample now asserts >=10% name-group slack, including all save
states in the original 96-case matrix as well as boundary/state samples.
The layout decision uses `max(59.75 * rootFont, 956)`, including the 75% case
where the px guard decides. Added 125% samples exercise the rem guards;
retained 64rem and 1023px samples are explicitly documented as masked historical
edges. At 75%, equality samples at 1023px and 1040px verify bounding-box width
within 0.01px; save-state checks also verify exact equality, including a new
956px/75% state cycle.

### Owner decision: reserve two lines in one-column stacks

The 390px/200% truncation was introduced by this branch's nowrap/ellipsis span
rule; it was not pre-existing. Earlier wording is corrected above. The owner
chose a two-line reserve in the <=32rem container and <=640px phone layouts.
Their full status span wraps with a two-line height cap, and the status box has
a minimum of `max(38px, 3.4em)` at line-height 1.7. At 100%, two lines use
36.448px, so the existing 38px minimum is retained; at 200%, the reserve grows
to 72.896px. Other layouts retain nowrap/ellipsis and short labels are unchanged.
One live region still exposes the full sentence once.

All original 390px/100% and 200% save-state cases now additionally check full
visibility, no CSS ellipsis, no horizontal or vertical clipping, and at most two
lines. Their original action/name geometry comparisons remain intact across
every save state. The future-status unit assertion has its own test with
`@ts-expect-error`; `tsconfig.app.json` includes all `src`, so both `npm run
build` and `npm run typecheck` type-check `src/test`. ESLint is separate.

Historical `scratch-evidence/` references are neutral relative placeholders for
an ephemeral scratch directory; developer absolute evidence paths were removed.
The lead confirmed that existing CI runner audio-fixture paths are exempt and
must remain unchanged.

### Verification and CI split

Initial targeted verification: **21 passed (18.0s)**. Lint passed; Vitest
**157 files / 1623 tests passed (22.98s)**; build and PWA verification passed
(89 unique precache URLs, 10 stable public assets). macOS visual:
**12 passed (38.5s)** with `--update-snapshots=none`. **No baseline PNG changed**:
the 100% reserve remains 38px, including narrow/phone captures.

The pre-split production collection has **412 tests** (407 in Round 17 plus
four 125% matrices and one 75% save-state cycle). The proposed split collects
**295 main + 117 toolbar = 412**, with exact project/spec-ID set equality and
zero intersection. Thus every existing and new production test belongs to
exactly one step; no storage/recovery/recording command changes are needed.
Focused toolbar/design verification, both Chromium and Mobile Chrome with
`--repeat-each=3`: **753 passed, 21 existing desktop-only skips**,
**420.839s**, zero unexpected/flaky results. Chromium: **387 passed**;
Mobile Chrome: **366 passed, 21 skipped**. All existing assertions and original
viewport samples remain; additions raise coverage by five tests per project.

The main production step retains its 900000ms global and 18-minute step limits,
excluding only the toolbar filename. Its new following toolbar-only step has a
360000ms global timeout and an 8-minute outer step limit. The prior Linux
112-test toolbar span was about 169.2s; six minutes provides over 2x that
measurement before the small additions. A new isolated local measurement and
actual CI step timings will be recorded below. Downstream storage, dev-origin,
guided-recording and stem-recording steps retain their prior commands and gates;
workflow triggers, runners, permissions and macOS visual behavior are unchanged.

The initial unfiltered production Chromium run passed **406 tests, 6 existing
device skips**, **322.552s**, zero unexpected/flaky results. An isolated
one-worker production toolbar run passed **117 tests in 126.067s**. The six-minute timeout is >2x the prior
169.2s Linux span and >2.8x the local isolated run, leaving >190s headroom even
against the slower prior Linux measurement.

A final additive assertion extends the >=10% name-slack check into every real
save state of the original 96-case matrix. Its first verification launch stopped
before collecting/running tests because the isolated timing run still owned the
shared preview port. That startup log is preserved; no assertion failed and no
configuration was loosened. The timing run completed, then verification was
restarted sequentially. Final repeated/full results follow below.

The full suite changed 36 capture files during execution; all 62 pre-run files,
including the pre-existing untracked captures, were restored byte-for-byte from
the private snapshot. Generated output is excluded from staging.


Final repeated verification after the original-matrix slack addition:
**753 passed, 21 expected desktop-only skips, 416.632s**, zero unexpected or
flaky results. Chromium: 387 passed; Mobile Chrome: 366 passed / 21 skipped.
The final lint run also passed. The final source is being rebuilt for the
unfiltered production rerun; the earlier successful full run and isolated
measurement remain recorded above.

The final focused attachments show **0 CSS px maximum observed action/name
rectangle change** across all 576 original-matrix executions (including 48 phone
executions). The existing 0.5px assertion tolerance was retained.


### Final local verification

| Check | Result |
| --- | --- |
| Lint, final source | PASS |
| Vitest | 157 files, 1623 tests passed; 22.98s |
| Build, final source | PASS; TypeScript + 89 precache URLs / 10 revisioned assets |
| Focused Chromium + Mobile Chrome, repeat each 3 | 753 passed, 21 existing skips; 416.632s; zero flakes |
| Unfiltered production Chromium, final assertions | 406 passed, 6 expected device skips; 319.786s; zero flakes |
| Isolated one-worker production toolbar timing | 117 passed; 126.067s |
| macOS visual, baseline updates disabled | 12 passed; 38.5s; no PNG changes |

The final full production run again restored all 62 pre-run capture hashes;
36 test-written captures were restored. No `output/` file is staged. The final
workflow selection is a disjoint 295 + 117 = 412 test partition, matching the
unfiltered final run. All cheap Round-18 additions were completed; none skipped.

### Fork CI

Source commit **373bd9b609c7b10341dd76220e44fd87efc11d94** was pushed to the
fork's `harness/studio-landing`. [Quality run 48707156970](https://github.com/sscommander79/op-patchstudio/actions/runs/48707156970)
completed **green on attempt 1**. No failed CI attempt or rerun was needed.

| Job | Status / evidence |
| --- | --- |
| quality-and-chromium | PASS; all executed steps succeeded |
| macos-visual | PASS; 12 tests, 39.3s reported / 40s step; unchanged baselines |
| browser-regressions: WebKit | PASS; 98 tests |
| browser-regressions: Firefox | PASS; 97 tests, 1 expected skip |
| browser-regressions: Mobile Chrome | PASS; 91 tests, 7 expected skips |
| browser-regressions: Mobile Safari | PASS; 91 tests, 7 expected skips |
| scheduled-browser-matrix | SKIPPED by the existing push-event condition |

Quality job `149721112360` ran the following verification steps:

| Step | Status | GitHub step duration / count |
| --- | --- | --- |
| Typecheck | PASS | 12s |
| Lint | PASS | 9s |
| Vitest | PASS | 78s step; 157 files / 1623 tests, 77.14s reported |
| Build / PWA verification | PASS | 16s |
| Chromium install | PASS | 16s |
| Main production Chromium, toolbar excluded | PASS | **660s; 289 passed / 6 expected device skips** |
| Toolbar layout stability, production Chromium | PASS | **201s; 117 passed** |
| Storage integration | PASS | 6s; 5 passed |
| Dev-origin stale service worker recovery | PASS | 12s; 1 passed |
| Synthetic recording and guided multisampling | PASS | 33s; 5 passed |
| Synthetic OP-XY stem recording | PASS | 18s; 1 passed |
| Artifact upload and executed setup/post steps | PASS | all succeeded |

The CI log explicitly collects **295 tests** in the main step and **117** in
the toolbar step. **289 + 6 skipped + 117 = 412**, matching the unfiltered
local collection and disjoint project/spec-ID set comparison. Every production
test is selected once. The combined production step time is **861s**;
individual timeout headroom is **240s main** and **159s toolbar**. Prior unsplit
Round-17 durations were 853s and 789s; these are observed runs, not a controlled
speed benchmark. Splitting gives each cohort its own timeout budget.

The Linux toolbar step exercised the 956/957/958px compact cases, the new
1040px floor and adjacent full-row samples, 75%/125% roots, equality checks,
and >=10% name slack at every one-row sample/state. All passed with Linux font
metrics. The 1024px and 1440px compact-height contracts passed. The owner-approved
phone reserve passed without any baseline update; **no desktop or narrow PNG
was modified**.

This report-only closure commit retains exactly the source/test/workflow files
validated at 373bd9b. Its own fork CI run will be watched to completion and
reported in the final handoff, following Round 17's closure procedure.
