# N7b — batch cleanup and measured global fit to size

Attempt: `opps-landing-N7b-2` · Tier: Gated · Base: `d22b8e3`.

Implemented on `harness/studio-landing`, following the owner-approved N7b amendment
in STATUS. Undo is session-only. Fit uses one global export tuple for the instrument.
No session/history schema, generator, encoder, device budget or visual baseline
was changed. Cold SPEC and STANDARDS reviews remain the integration owner's gates;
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
- Four new unit/component test files and `tests/e2e/n7b-processing.spec.ts` cover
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
loop retains its crossfade fraction and drops stale raw frame provenance. Original
buffer references remain available to Undo within the existing history limits.

### Fit search and measurement

1. Measure current settings first when the rate is explicit. Original rate is
   never proposed, including for N5 accepted resampled imports.
2. Step down rates through 44100, 22050, 11025, skipping rates above an already
   explicit current setting and deduplicating identical tuples.
3. At the lowest rate reached, switch to mono.
4. Reduce depth through lower 24, 16, 8 choices. Never introduce 12-bit, whose WAV
   container consumes 16-bit storage. An existing 12-bit choice can remain during
   the earlier rate/channel stages; the depth-reduction stage moves below it.

First measured fit wins. This is a deterministic ordered policy: preserve stereo
and depth until rate reductions are exhausted, then trade stereo, then precision.
It is not claimed to optimize perceptual quality. An unchanged current tuple is a
no-op under the existing history policy; actual setting changes form one Undo step.
Original depth/channels retain their existing global source-preserving semantics.

Every candidate calls `generateDrumPatch()` or `generateMultisamplePatch()` with
its real settings. The returned ZIP is read and the byte lengths of its WAV/AIFF
entries summed. This includes SMPL/loop metadata, headers and padding, and excludes
`patch.json` and archive overhead. Drum membership matches include-unassigned;
multisample membership uses included exportable zones. Nothing in the generator
or export format changed.

Measurement starts only on explicit action, outside render, and yields before
candidates so busy state can paint. Abort is checked between measurements and on
unmount. Apply synchronously verifies unchanged settings, sample-array identity,
imported preset, mapping and membership immediately before dispatch; no await
separates that check and the edit. Stale proposals cannot apply. A cannot-fit result
has no edit action, no history entry and shortfall = measured minimum minus budget.

Measured regression fixture: 1,500,000 frames of generated stereo PCM at 44.1 kHz,
24-bit WAV, measures **9,000,088 bytes** before fitting. The first fit is
22.05 kHz / source channels (stereo retained) / 24-bit, measuring **4,500,088 bytes**,
within the unchanged **8,388,608-byte** budget. Applying and regenerating yields
the same measured count. The small impossible-fit fixture at 11.025 kHz / mono /
8-bit measures **1,192 bytes** against a 1-byte injected test budget, reporting
**1,191 bytes** shortfall. Production always uses the existing device constant.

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
| Freshness/cancellation | `rejects stale Apply and aborts measurement without an edit`; component `fit displays measured bytes asynchronously, applies once and blocks a stale proposal` |
| Accessible Processing controls and keyboard | `N7bProcessing.test.tsx`: focused selection/Select all/Undo test; `Processing traps keyboard focus and Escape restores the trigger without applying` |
| Real Chromium journeys | Two `n7b-processing.spec.ts` cases (drum and multisample): keyboard Processing, real shorter exported audio, byte-identical encoded audio after Undo, fit preview/Apply, settings restored by one Undo |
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

- G-local: `npm run check` passed; **166 files / 1,718 tests passed**; typecheck,
  lint, production build and PWA verification passed. Final source rerun
  is recorded in the implementation handoff.
- G-e2e: `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` —
  **412 passed, 6 existing skips, 0 failed, 0 flaky**, exit 0 (2.3 minutes).
  No N7b test is skipped.
- Focused real Chromium smoke: **2 passed**, 0 failed, 0 flaky.
- macOS visual: `CI=1 npm run test:visual` — **12 passed**, 0 failed. All 12 baseline
  PNG hashes remain identical; snapshots were not updated.
- Formatting check on all 12 changed/new TypeScript source and test files passed.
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
   sensible after trimming. Host tests, not hearing alone, establish DC mean bounds.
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
