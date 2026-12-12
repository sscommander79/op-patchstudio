# N7b — batch cleanup and measured global fit to size

Current attempt: `opps-landing-N7b-8` · Tier: Gated · Review-fix base: `2aae22d`.
Initial implementation: `opps-landing-N7b-2`, base `d22b8e3`.

Implemented on `harness/studio-landing`, following the owner-approved N7b amendment
in STATUS. Undo is session-only. Fit uses one global export tuple for the instrument.
No session/history schema, generator, encoder, device budget or visual baseline
was changed. Cold SPEC and STANDARDS re-reviews remain the integration owner's gates;
host verification is not device acceptance.

## Discovery background and approved dispositions

The first attempt stopped correctly before product changes. Discovery established:

- DrumTool and MultisampleTool each focus one sample index; neither has batch
  sample selection. Export inclusion and multi-file upload are separate concepts.
  The approved Processing dialog now provides an explicit checkbox selection set.
- `audio.ts` already supplies normalization, loop-end cutting, limiting and format
  conversion, but not threshold-based batch silence removal, fades or DC removal.
  Existing trim controls edit markers. `UPDATE_DRUM_SAMPLE` and
  `UPDATE_MULTISAMPLE_FILE` can replace buffers; `BATCH_EDIT` groups updates.
- `projectHistory.ts` retains immutable AudioBuffer/File references and cloned
  metadata, bounded by 100 entries and 128 MiB of historical assets. Restore clears
  history. Current OPAS storage is lossless planar Float32 and retains source File
  bytes separately. The owner approved preserving this session-only Undo policy.
- Preflight estimates complete encoded audio files using a fixed header allowance;
  it does not measure them. The approved fit measurement counts complete actual
  encoded WAV/AIFF files, including metadata and padding, excluding JSON and ZIP
  overhead. Preflight's existing estimate remains unchanged.
- Rate, depth and channel settings are global per instrument, with Original
  sentinels and N5's explicit-rate rule for resampled imports. The owner approved
  one global fit tuple. No per-sample override or persistence extension was added.
- N6 memoization, sticky keyboard and pointer handling are unchanged. N7a's
  buffer-identity peak cache remains valid because all cleanup returns new buffers.

## Changes

- `src/utils/audioCleanup.ts`: pure immutable cleanup operations and an atomic
  batch-action builder. Each operation copies audio, including no-ops. Non-finite
  PCM and invalid controls fail before any dispatch.
- `src/components/common/ProcessingDialog.tsx`: shared Carbon controls and the
  existing AccessibleDialog focus/keyboard pattern. Each instrument's collapsed
  audio Advanced settings contains its Processing entry. The focused loaded sample
  starts selected; Select all and individual checkboxes select the batch.
- Controls: Trim silence toggle (initially on); threshold -60 dBFS and pre-roll
  5 ms; fade-in/out initially 0 ms; linear/equal-power curve; DC removal initially
  off. Every control has an accessible name.
- `src/utils/fitToSize.ts`: deterministic candidate search, actual-generator size
  measurement, source freshness checks and a single settings BATCH_EDIT.
- `src/components/common/FitToSize.tsx`, mounted inside ExportPreflight: explicit
  Find fit plan action, busy status, global tuple and measured bytes/budget,
  Apply, cannot-fit shortfall, and stale-proposal/error messages.
- `src/styles/carbon.scss` adds the two component styles needed by the new Carbon
  Checkbox and NumberInput controls. Local Processing aliases bind Carbon colors
  to the dialog surface; no global theme or baseline override was added.
- Six unit/component test files (two added in review round 1) and `tests/e2e/n7b-processing.spec.ts` cover
  numeric behavior, exact audio, history, persistence, exports and keyboard journeys.

### Cleanup definitions

Silence means absolute amplitude below the inclusive Float32 threshold
`10 ** (dBFS / 20)` on every channel. Trim keeps the union of channel activity,
`ceil(preRollMs * rate / 1000)` frames before the first signal, and audio through
one frame past the final signal. A wholly below-threshold clip retains its length
and samples in a new buffer, avoiding an empty AudioBuffer. Threshold input is
bounded to -160..0 dBFS.

Fades use rounded millisecond frame counts, clamped to the clip length. N fade
frames span zero to one inclusively; a one-frame fade is zero. Linear gain is
`t`; equal-power gain is `sin(pi * t / 2)`. Overlapping fades multiply. DC removal
subtracts each channel mean independently. Batch order is trim, fades, then DC
removal, so asymmetric fades cannot leave a new DC mean. As the dialog explains,
DC subtraction can shift fade endpoint levels when both operations are enabled.

Trim/loop markers are translated by the removed leading duration and clamped by
existing range helpers. Original File bytes remain attached. A shortened imported
loop preserves its crossfade frame length by rescaling its fraction, subject to
the existing normal-edit 75% clamp, and drops stale raw frame provenance. Original
buffer references remain available to Undo within the existing history limits.

### Fit search and measurement

1. Candidate 0 is the current tuple, including Original when N5 permits it.
   `isResampledSource()` excludes Original for accepted/derived resampled imports.
   If current settings fit, show Already fits with measured bytes, offer no Apply,
   dispatch nothing and create no history entry.
2. Step down through 44100, 22050, 11025 without exceeding either the current
   explicit rate or the highest included-source ceiling. Each source's ceiling is
   the lower of its known original file rate and decoded-buffer rate; without a
   known original rate, use its buffer rate. Excluded/unassigned files do not raise
   the ceiling unless the export membership includes them.
3. At the lowest eligible explicit rate, try mono. If no explicit rate reduction
   is legal, keep the permitted current rate (including Original) while trying mono.
4. Reduce depth through lower 24, 16, 8 choices, using the same included sources.
   Never introduce 12-bit as a depth reduction; its WAV container uses 16-bit storage.

First measured fit wins. Original is inspected as the current policy, never newly
chosen as a reduction. If a source ceiling is below the lowest offered explicit
rate, no higher-rate reduction is invented: mono and depth reductions still use
the permitted current rate. Original is not newly chosen in these steps. A
cannot-fit shortfall uses the last candidate actually measured and names its
rate, channel policy and depth. If N5 blocks Original and no explicit candidate
is eligible, report a clear rate-compatibility error and apply nothing.

`deviceExportRequest.ts::prepareDeviceExport()` is the shared pure seam for drum
membership, included source selection, and rate/depth/channel/format arguments.
Both `usePatchGeneration()` (the real download route) and measurement call it.
The hook's legacy default includes unassigned files unless explicitly false;
preflight and fitting pass their explicit checkbox choice. Multisample retains
its existing included-zone rules. Generator/encoder code and formats are unchanged.

Each candidate generates the real ZIP, sums complete WAV/AIFF entry lengths,
including headers/metadata/padding, and excludes JSON and ZIP overhead. Unit tests
compare against the real download hook, and Chromium compares displayed bytes to
actual preflight downloads. No decoded-memory estimate is used for fitting.

Measurement starts on explicit action outside render and yields between candidates.
Abort is checked before/after measurement and on unmount. Results contain only
primitive freshness tokens backed by weak object identities: they retain no old
AppState, settings object, sample array or audio asset. Apply checks the instrument,
settings, samples, imported preset, mapping and membership before one BATCH_EDIT.
The applied message clears after subsequent musical-state/membership changes,
including Undo, and does not reappear merely on Redo.

The generated unit fixture measures **9,000,088 bytes** before fitting and
**4,500,088 bytes** after a 22.05 kHz / keep-channels / 24-bit plan. The impossible
fixture measures **1,192 bytes** against a 1-byte injected test budget and reports
**1,191 bytes** shortfall. Production keeps the existing **8,388,608-byte** budget.
The new real-download Chromium fixture contains 2,200,000 stereo PCM16 frames at
44.1 kHz (over budget) and fits at 22.05 kHz; both the displayed measurement and
actual downloaded audio file measure **4,400,112 bytes**. A drum download also
matches the displayed measurement with its unassigned audio explicitly included.

## Acceptance evidence by test name

All numeric/state tests below use generated signals, not owner audio.

| Requirement | Test evidence |
| --- | --- |
| Trim threshold/channel union/pre-roll | `audioCleanup.test.ts`: `trims using the union of channels and the inclusive dBFS boundary, retaining pre-roll`; `uses -60 dBFS and 5 ms defaults, rounds pre-roll up and clamps it at the beginning` |
| Fade endpoints/midpoint, both curves | `fades linear at endpoints and midpoint in milliseconds`; equal-power variant; `clamps overlong fades and treats a one-frame fade as silence` |
| DC mean < 1e-4 on each channel | `removes each channel mean independently below 1e-4 on generated signals`; both batch/Undo tests also check final combined-processing means |
| No mutation/new asset on every operation | Six `%s returns a new buffer and preserves every input sample exactly` cases, including trim/fade/DC no-ops; batch tests compare every original channel exactly |
| One-step exact Undo and original N7a peaks | `sampleProcessing.test.ts`: drum/multisample `cleanup is one exact Undo step and restores N7a original peaks`; component test also checks the original summary identity |
| Exact processed audio after save/restore; history empty | Drum/multisample `save/restore retains processed Float32 channels exactly and clears history`, using actual IndexedDB session manager and OPAS; Undo after restore is a no-op |
| Marker/loop translation, unselected samples | `remaps trim and loop markers into the copied buffer and leaves unselected samples untouched` |
| Real encoded bytes and membership | `fitToSize.test.ts`: drum/multisample `measurement counts complete encoded WAV/AIFF entries, excluding JSON and ZIP overhead`; `uses the export membership choice for unassigned drums and excluded multisample zones` |
| Deterministic first-fit/global one-step Undo | `visits current, lower rates, mono, then lower depths in a fixed order, never 12-bit`; drum/multisample `returns the same first-fit plan and applies/undoes all settings in one step` |
| Actual over-budget export becomes <= budget | `fits a genuinely over-budget preset using the unchanged 8 MiB device budget and real exported bytes` |
| Explicit impossible fit; exact unchanged state/history | `cannot fit reports the measured minimum shortfall without changing state, PCM, or history` checks state serialization, exact PCM, unchanged history and a null apply action |
| Freshness/cancellation | `rejects stale Apply and aborts measurement without an edit`; component `a changed fit applies once, blocks stale proposals and clears its applied message after Undo`; `unmounting while measuring aborts the request and never dispatches its late result` |
| Accessible Processing controls and keyboard | `N7bProcessing.test.tsx`: focused selection/Select all/Undo test; `Processing traps keyboard focus and Escape restores the trigger without applying` |
| Real Chromium journeys | Four `n7b-processing.spec.ts` cases: drum/multisample cleanup and byte-identical exported Undo; valid Original already fits with no Apply; a real over-budget multisample reduction/download and one-step settings Undo; drum include-unassigned measurement/download equality |
| Generator output unchanged | Existing `N7aExportIdentity.test.ts` passes all three whole-ZIP SHA-256 hashes unchanged; existing patch-generation and export-integrity tests pass |

The fit unit tests substitute only the browser OfflineAudioContext renderer
boundary to supply deterministic frames. Encoders, conversion orchestration,
generators, archives and byte counting are real. Chromium smoke uses the real
browser renderer and encoders. Float32 Undo comparisons are exact channel arrays;
mean/fade numeric tolerances are not used for identity assertions.

## Test-first evidence and fixture corrections

Test commit `cf270fd` precedes implementation commits. A no-op skeleton produced
an intentional red run: **24 failed / 3 passed** across three files. Behavioral
failures included missing trim/fade/DC effects, returning original assets, empty
fit-candidate order and absent batch edits. That red run also exposed a new-test
Blob fixture problem; it is not represented as 24 independent behavioral proofs.
After implementation: **59 passed** across the utilities plus existing export
identity/generation tests; **30 passed** across all four new unit/component files.

No pre-existing test or assertion was changed, skipped, deleted or weakened.
Corrections were confined to N7b's new tests:

- Fit fixtures use the existing browser Blob/FileReader setup rather than mixing
  Node Blob with jsdom FileReader; the multisample generator call supplies its
  gain argument before format; a computed settings assignment was narrowed by
  instrument for TypeScript. Expected byte comparisons remained unchanged.
- The component probe reads `useProjectHistory()` alongside `useAppContext()`.
  Exact-name queries use anchored regexes, because Testing Library has no
  Playwright-style `exact` option. Undo checks also cover empty restored drum pads
  as null rather than trying to read their PCM. Loaded-channel identity checks stay.
- Drum direct-pad loading bypasses import review; only multisample intake calls
  that helper. Closing preflight without downloading stays in Prepare, now
  explicitly asserted; the smoke no longer clicks a nonexistent Back to keys.
  DC selection uses focus/Space and asserts checked state with styled Carbon inputs.
- Added explicit measured byte assertions (9,000,088, 4,500,088 and 1,192). These are new
  checks, not altered existing expectations.

Focused failures were inspected before subsequent runs. The first full Chromium run found four OP-XY light-theme contrast failures, all
on the new Processing entry. The new Carbon buttons now explicitly use existing
studio foreground/panel tokens and a foreground-colored border. The four focused
contrast cases then passed. No existing assertion, timeout or tolerance changed.

## Gates

- G-local: `npm run check` passed; **168 files / 1,737 tests passed**; typecheck,
  lint, production build and PWA verification passed. Final source rerun
  is recorded in the implementation handoff.
- G-e2e: `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` —
  **414 passed, 6 existing skips, 0 failed, 0 flaky**, exit 0 (2.3 minutes).
  No N7b test is skipped.
- Focused real Chromium smoke: **4 passed**, 0 failed, 0 flaky.
- macOS visual: `CI=1 npm run test:visual` — **12 passed**, 0 failed. All 12 baseline
  PNG hashes remain identical; snapshots were not updated.
- Formatting check on the review-fix TypeScript source and test files passed.
- Fork Quality CI on the pushed report candidate is recorded in the final
  implementation handoff, including run ID and every job result. It is not
  substituted by previous-node CI. Required cold reviews remain pending lead work.
- Pre-existing output is backed up before browser runs and restored with a complete
  file/hash comparison before handoff: all **62 original output files** restored
  exactly, including the pre-existing untracked folder. No output, cache or secret
  is staged.

The local Max reference lookup corroborated dBFS decade levels but did not cover
pre-roll/fade/DC definitions; those definitions are explicit above and numerically
tested. Carbon API lookup through find-docs/Context7 returned the official Checkbox
controlled-state and NumberInput callback documentation; installed declarations
were checked too. Sources: [Checkbox controlled state](https://github.com/carbon-design-system/carbon/blob/main/packages/react/src/components/Checkbox/Checkbox.mdx) and [NumberInput callback](https://github.com/carbon-design-system/carbon/blob/main/docs/migration/v11.md). No dependency was added or upgraded.

## N8 owner device checks

Bind checks to the exact landing candidate SHA through the PR, as N8 requires.

1. Transfer one processed drum and one processed multisample preset with distinctive
   stereo channels. Play every processed pad/key range plus an untouched sample;
   confirm assignment, pitch, duration, stereo orientation, attack/pre-roll and end.
2. Check short/long fades with both curves and DC removal alone and combined.
   Listen for clicks or shifted tail levels; verify loop points/crossfades remain
   sensible after trimming. For the 100,000-frame / 10,000-frame-crossfade fixture,
   removing 50,000 leading frames must retain 10,000 exported crossfade frames;
   larger fractions follow the documented 75% normal-edit clamp. Host tests, not hearing alone, establish DC mean bounds.
3. Before reload, Undo cleanup once and export; verify original playback and markers.
   Reapply, wait for autosave, reload and restore: processed sound must remain,
   and Undo must initially be unavailable (history resets by owner decision).
4. Fit each instrument using one global tuple. Compare the displayed rate/channel/
   depth and complete-audio byte count with the exported files; transfer the exact
   archive and audition all regions for pitch, duration and acceptable quality.
   Exercise stereo retention and mono reduction, both lower rates and lower depths,
   and WAV/AIFF if both formats are used. N5 source-rate notices must remain visible.
5. Before reload, Undo a changed fit tuple once and export; confirm all original
   global format settings return together. Reapply, save/reload and confirm the
   fitted settings persist, with empty history after restore.
6. On a deliberately too-large project, verify Cannot fit names the byte shortfall
   and leaves settings/audio/Undo availability unchanged. Do not transfer a failed
   plan. Unchanged current settings that already fit need no new Undo entry.
7. Recheck the existing N1/N7a visual references and the new keyboard-operable
   Processing/fit dialogs. Host/browser passes do not establish OP-XY acceptance.


## Review round 1 fixes

Attempt `opps-landing-N7b-5`, starting from reviewed head `8b2dcf3`. The cold reviews
reported SPEC 0 BLOCKER / 2 SHOULD-FIX / 3 NICE-TO-HAVE and STANDARDS 0 BLOCKER /
4 SHOULD-FIX / 8 NICE-TO-HAVE. The lead verified and directed the four unique
should-fixes below. Commit `3795498` records their failing tests before the fixes.

### F1 — Original and source-rate ceiling (SPEC S1 / STANDARDS S3)

Current valid Original is now measured as candidate 0. A fitting current tuple
returns `already-fits`, with no Apply action or history entry. Reduction candidates
respect both known original/decoded source rates and the actual included set;
resampled imports still require explicit rates under N5. The added fallback edge
case also prevents treating a resampled 22.05 kHz file as a 44.1 kHz source merely
because its decoded buffer is 44.1 kHz.

Tests: `F1: keeps an already-fitting 22.05 kHz Original preset unchanged with no
apply action`; `F1: over-budget Original sources never receive a rate above the
highest included source`; `F1: a resampled import rejects Original and cannot
increase its known source rate`; the below-rate-floor case; and the real-context
UI test `F1: fitting current Original settings says already fits and offers no
Apply or history entry`.

Red evidence: the first two tests failed with `fits` instead of `already-fits`
and a 44100 candidate above the 22050 ceiling. The resampled edge test separately
failed the ceiling predicate before its fix. All now pass.

### F2 — Shared real-download request and byte equality (SPEC S2 / STANDARDS S4)

`prepareDeviceExport()` supplies membership and argument mapping to both paths.
Its unit coverage checks mapped-only/all-drums and included multisamples. Both
mode-specific tests `F2: %s measurement and the actual download hook share
membership and arguments` run the real hook, capture its actual downloaded Blob,
and sum encoded audio entries independently. Existing N7a ZIP hashes and generator,
export-integrity and hook tests remain unchanged and green.

Chromium tests: `F2: an over-budget multisample fit matches the real downloaded
audio byte count` checks a genuine reduction, displayed/downloaded equality at
4,400,112 bytes, budget compliance, and one Undo restoring rate 44100. `F2: a drum
download with unassigned audio included matches the displayed measurement` checks
two actual encoded files with the checkbox enabled.

Red evidence: the two hook/measurement tests observed zero shared-helper calls
instead of two before wiring. This detects the missing shared seam; it is not
claimed as a pre-existing numeric mismatch. Both now pass. The four focused real
Chromium cases also pass.

### F3 — Explicit confirmation when the new Undo snapshot cannot be retained

`projectHistory.ts::canRetainUndoSnapshot()` is a small pure predictor using
`retainedAssetBytes(after, [before])`, defaulting to the unchanged 128 MiB cap.
`bound()`, the 100-entry limit, saved session shape and history behavior are
unchanged. Before dispatch, Processing computes the resulting state. If its own
new snapshot cannot fit, it retains the prepared action locally and shows
“This change is too large to undo in this session”, disables normal Apply, and
requires the separate Apply without Undo action. Back to cleanup cancels that
confirmation. Controls are individually disabled during confirmation so the
existing focus trap correctly excludes them.

Tests: `F3: predicts losing the new Undo entry across the asset cap with injected
small limits` crosses 31/32 bytes and checks shared live assets cost zero; `F3: a
cleanup over the Undo cap waits for explicit Apply without Undo confirmation`
checks unchanged audio/history before confirmation, warning, disabled normal
Apply, keyboard focus loop and explicit confirmation.

Red evidence: the cap predicate incorrectly returned true at 31 bytes, and normal
Apply closed the dialog without any warning. Both failed before the fix and pass
now. The production cap was not reduced for testing.

### F4 — Crossfade frame preservation (STANDARDS S2)

On trim, the new fraction is `oldFraction * oldFrames / newFrames`, clamped to
0..0.75. The normal-edit rule is the `UPDATE_ALL_MULTI_SAMPLES` case in
`src/context/AppContext.tsx`, which clamps fraction to 0.75, and the normal-save
path in `src/components/common/WaveformZoomModal.tsx`. The archive's broader
0..1024 compatibility range for legacy imported values remains unchanged; it is
not the normal editing range. Raw old frame provenance is removed after trim.

Tests: `F4: trim preserves 10000 exported crossfade frames when 50000 leading
frames are removed` runs the real generator and parses patch.json; `F4: rescaled
crossfade uses the existing 75 percent editable clamp` covers the clamp.

Red evidence: the real exported crossfade was 5000 rather than 10000 frames before
the fix. Both tests now pass, with the original fraction unchanged in the input.

### Requested nice-to-haves

- SPEC N1: `cannot fit displays the byte shortfall with no Apply button or dispatch`.
- SPEC N2: Original depth and keep-channel policies use explicit “original …
  (unchanged)” wording. Both internal keep-channel values (0 and 2) are tested;
  the display never implies stereo conversion of mono sources.
- STD N3: `included samples alone set the rate ceiling, Original eligibility and
  bit-depth reductions` verifies include-unassigned affects all three consistently.
- STD N5: results contain only primitive freshness tokens (test name states this);
  `a changed fit applies once, blocks stale proposals and clears its applied
  message after Undo` checks message lifetime and no revival on Redo.
- STD N6: `all cleanup operations off disables Apply with no dispatch or history
  entry`; the per-operation new-buffer-on-no-op contract is unchanged.
- STD N7: impossible-fit tests check a dispatch spy, unchanged present identity
  and empty history; DC and DC-no-op use distinct nonzero/zero-mean fixtures.
  `aborts while a measurement is pending and never visits a second candidate`
  and `unmounting while measuring aborts the request and never dispatches its
  late result` cover both requested cancellation paths.
- STD N8: `processingButtonStyle.ts` factors all repeated button colors; new imports
  group external dependencies before local modules.

### Corrected node-owned assertions and fixtures

No pre-N7b assertion was changed, deleted or skipped. The lead explicitly approved
correcting the two Original-to-44100 expectations and the self-referential size
assertion. Old/new dispositions:

| Node-owned test | Old assertion | Corrected assertion |
| --- | --- | --- |
| `N7bProcessing.test.tsx`, fit case | Original 0 produces 44.1 kHz, Apply changes rate to 44100 and adds Undo | Already fits at Original, measured bytes shown, no Apply, settings retain their identity and history stays empty |
| `n7b-processing.spec.ts`, two smoke variants | Original 0 proposes 44.1 kHz, Apply then Undo restores 0 | Already fits at Original, no Apply, rate stays 0; real reduction Apply/Undo is covered by the new over-budget download case |
| `fitToSize.test.ts`, membership | `measure(true) === measure(false) * 2` | Measurement equals audio entry sizes independently read from a real generated ZIP; both hook routes and real preflight downloads also match |
| `fitToSize.test.ts`, impossible fit | `expect(history).toEqual(createHistory(state))` | Apply action is null, dispatch spy is never called, present remains the original state object, and past/future remain empty |
| `audioCleanup.test.ts`, DC/no-op cases | Both cases used the same zero-mean signal | DC uses nonzero-mean signals; DC no-op uses zero-mean data and additionally checks identical output PCM in a fresh buffer |

The stale-proposal assertion removed from the corrected original UI sequence is
retained in the new changed-fit feedback test and utility stale-Apply test. The new
feedback test's dispatch fixture was corrected to reduce BATCH_EDIT's action list,
matching the real history reducer; its expected rate/behavior was unchanged.
The confirmation UI test also asserts keyboard focus wraps to Apply without Undo.

### Known limitations kept on the owner list

- STANDARDS N1: DC removal after fades can move fade endpoints off zero.
- STANDARDS N2: fades and silence trim operate on full buffer edges, not the in/out
  marker selection; markers are translated/clamped after trim.
- STANDARDS N4: cleanup and parts of fit measurement still use the main thread.
  Async boundaries/yields do not remove the synchronous copying/encoding cost.

### Review-round verification

Final local gates passed: npm run check exit 0 (168 files / 1,737 tests), production
Chromium 414 passed / 6 existing skips / 0 failed / 0 flaky, and macOS visual 12
passed. All 12 baseline PNG hashes are unchanged. The original 62 output files
were restored and hash-verified after browser runs. The pushed fork Quality run is
recorded in the final implementation handoff. No prior-node or initial-implementation
CI result substitutes for the review-fix candidate. Cold re-reviews remain pending
integration-owner work. Physical N8 acceptance remains unverified.

## Review round 2 fixes

Attempt `opps-landing-N7b-8`, delta-only from `2aae22d`. Round 2 reported no
BLOCKERs: SPEC 2 SHOULD-FIX / 3 NICE-TO-HAVE, STANDARDS 3 SHOULD-FIX /
5 NICE-TO-HAVE. This round addresses only the four assigned findings F5–F8 and
three requested additions. Test commit `3c9a8e9` precedes product fixes.

### F5 — State the full history loss (SPEC S2 / STANDARDS S2)

The warning now states: “This change is too large to keep in Undo. Applying it
clears all Undo history for this session.” Normal Apply remains disabled until
an explicit Apply without Undo action. `canRetainUndoSnapshot` documents its
assumption that there is no open edit group. A small optional byte-limit argument
on `reduceHistory` threads into the existing private `bound()` path for tests;
production still defaults to 128 MiB, with the same entry limit and behavior.
No history/session format changed.

Tests:

- `F5: confirming an over-cap cleanup clears real past and future, and Undo does
  nothing`: real AppContext provider/reducer, a real original buffer exceeding
  128 MiB by four bytes, three prior settings edits and one Undo. Before cleanup,
  past has two entries and future has one. The actual predictor runs unmocked.
  Confirming cleanup empties both stacks; a subsequent Undo leaves present and
  processed buffer identity unchanged.
- `F5: predictor and real history bounding agree at a %s-byte limit`: a 32-byte
  historical asset at injected limits 31 and 33. The predictor and the actual
  retained past agree on both sides of the cap.

Red: the warning test showed the old “losing Undo for this change” text; the new
small-limit test demonstrated its missing bound-limit seam. Green: all three F5
cases pass. The existing F3 dialog test also checks the stronger warning.

### F6 — Keep keyboard focus through transitions (STANDARDS S3)

Processing moves focus to Apply without Undo when confirmation appears and back
to Apply cleanup when Back to cleanup removes it. Fit uses `aria-disabled` while
measuring, with a guarded handler, rather than disabling its focused button. The
button keeps focus through busy and result states; the result remains a status
announcement. External disabled state remains respected.

Tests: `F6: cleanup focus moves to confirmation and returns on Back without manual
focus` and `F6: Find fit plan retains focus while busy and on the announced result`
assert `document.activeElement` at each transition. The latter also checks that
Enter while busy cannot start a second measurement. The F3 test's manual
Cancel.focus()/Tab workaround was removed and replaced with the real confirmation
and Back transitions.

Red: cleanup focus stayed on disabled Apply cleanup; fit's focused button had a
native disabled attribute. Green: both F6 tests and the strengthened F3 sequence
pass (three focused cases).

### F7 — Continue reductions at a permitted current rate (STANDARDS S1)

Removed the early return for Original/above-ceiling current rates. If the current
rate is permitted but no explicit lower rate is legal, the search continues with
mono, then lower depth at that same rate. An N5-disallowed Original without an
eligible explicit rate still yields no candidates. No new upsampled rate is
introduced. Cannot-fit results record `measuredSettings`, a primitive tuple for
the last measured candidate; the UI names that tuple instead of claiming an
unspecified minimum.

Tests: `a source below the offered rate floor keeps Original while reducing
channels and depth` checks the complete 0/stereo/24 → 0/mono/24 → 0/mono/16 →
0/mono/8 sequence and the last failed tuple. Parameterized `F7: 8 kHz sources can
fit at current rate %s via mono or depth without a legal rate reduction` covers
Original and explicit 11025. Each case uses real encoded byte budgets and checks
fits at mono/24, mono/16 and mono/8 without changing its current rate.
`cannot fit displays the byte shortfall with no Apply button or dispatch` now
also checks that actual measured settings are named and “minimum settings” is absent.

Red: only the Original stereo/24 candidate existed; both 8 kHz scenarios returned
cannot-fit despite their smaller real mono budgets. Green: all three cases pass.

### F8 — Prove mapped-only drums against the real hook download (SPEC S1)

`F8: excluding unassigned drums matches the real hook download and is strictly
smaller` loads a kit with a mapped and an unassigned pad. It measures both choices,
then calls the real download hook with `{ includeUnassigned: false }`, captures
its ZIP, independently sums complete audio entries, and asserts equality with the
false measurement, one audio file, and strictly fewer bytes than the true choice.

The existing implementation already passed this new test; no production download
change was needed. Red evidence is explicitly a controlled regression check:
temporarily forcing the hook's include-unassigned argument to true made the test
fail (two downloaded audio entries instead of one). The hook was restored
byte-for-byte immediately. This is test-sensitivity evidence, not a claim that
the reviewed implementation had a numeric mismatch. The restored hook and the
full focused suite pass.

### Requested additions, node-owned corrections and fixture completions

- STANDARDS N4: only the over-budget e2e case has a 60-second plan assertion and
  a 120-second test bound, explicitly allowing the expensive real export path.
- STANDARDS N3: `download preserves generator zone error text for root $rootNote`
  covers conflicting root 60 and invalid root 128. Each asserts a fixed full error
  string from both the real generator and real hook, state.error, and no download.
  The shared membership helper did not change either error; production is unchanged.
- SPEC N3: applied fit status now names rate, channel policy, depth and measured
  bytes/budget. The existing changed-fit component test asserts the full applied
  description and still checks message clearing after state changes/Undo.

Approved node-owned assertion corrections (no pre-N7b assertions changed):

| Test | Old | New |
| --- | --- | --- |
| Below-offered-rate-floor fit test | Only `{sampleRate:0, channels:2, bitDepth:24}` measured | Current tuple, then mono/24, mono/16 and mono/8 at Original; impossible-fit retains the last tuple |
| F3 confirmation dialog test | Warning mentions loss for this change; manually focus Cancel and Tab | Warning states all session Undo is cleared; automatic focus on confirmation and return on Back |
| Over-budget N7b e2e | Default plan assertion/test time limits | Explicit 60-second assertion / 120-second journey bounds, as requested |

New-node test corrections: the new zone-error expectation used C4 for MIDI 60;
this project's existing note-label convention is C3, and the fixed expectation
now matches the unchanged generator. Its restore fixture gained required
`originalIndex` fields without changing any expectation. The first full check
stopped at TypeScript on that fixture; focused typecheck then passed before the
full gate was retried.

Round-2 owner-list limitations remain: no-op trim still replaces its buffer and
creates history by the binding new-buffer rule; DC removal may exceed +/-1.
The prior owner-list limitations (DC after fades, full-buffer edge processing,
main-thread work) also remain unchanged. Physical N8 acceptance and cold re-review
belong to the integration owner.

### Review-round verification

Final local gates: `npm run check` exit 0, 168 files / 1,747 tests passed;
production Chromium exit 0, 414 passed / 6 existing skips / 0 failed / 0 flaky;
macOS visual exit 0, 12 passed. All 12 baseline PNG hashes remain unchanged.
All 62 original output files were restored and hash-verified after browser tests.
The focused regression/export-identity suite passed 49 tests across six files,
including all three existing N7a whole-ZIP identity hashes. Formatting of all nine
changed TypeScript/TSX files passed. The final handoff records the fork Quality
run and every applicable job status bound to the exact pushed SHA. No earlier
candidate's CI result substitutes for this review-fix head.
