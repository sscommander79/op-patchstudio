# N7a — visual features

Attempt: `opps-landing-N7a-2` · tier: Standard · base: `9ed3cced45e1484ae4041975b46955d80fdf9726`.

Implementation complete; required gates and cold STANDARDS review determine acceptance. CI results are recorded by the handoff after the final push; no review approval is claimed here.

## Discovery and approved decisions

Attempt 1 stopped before product changes. The existing `zoneMap` in `MultisampleTool` is an audition lookup, not visible range bars. `projectHistory` preserves original audio references and Undo restores those references. The lead accepted a new read-only region below the multisample keyboard and clarified cache invalidation to mean **no stale peaks after trim, processing or Undo**. Undo correctly reuses the original buffer's cached summary; it does not force recomputation. No history or export policy was changed.

## Changes and acceptance evidence

### Export key ranges

`MultisampleZoneMap` calls `multisampleExportRanges(zones)` directly. `patchGeneration.ts` and `multisampleZones.ts` are byte-unchanged from the base. Successful rows follow export order, including descending input fixtures. Labels show inclusive note names and MIDI numbers. Bar offsets and widths use the shared 128-key scale. Bars have `aria-hidden="true"`; all meaning is in readable row text within the named region. Colors use existing theme variables.

Excluded sources and sources missing a file or audio buffer are **omitted**, consistent with export's source filter. An explicit empty state covers no exportable audio. A conflict keeps every exportable-source row visible, labels the conflicting occupants “Conflict” with their root, labels other rows “Export blocked”, draws no bars, and includes the existing conflict messages. Audition continues using its existing policy.

Tests in `src/test/components/MultisampleZoneMap.test.tsx`:

- `renders the exact export ranges for %s in export order`: gaps, adjacent zones, single zone; checks both rendered low/high attributes, text, exact geometry, ordering and decorative accessibility.
- `keeps every exportable source visible for an N5 duplicate-root conflict, with no bars`: both conflicting occupants, unrelated row, no bars, full conflict message.
- `omits excluded and audio-less sources and derives the remaining coverage from export`: checks omissions, full remaining coverage and C4 naming.
- `shows an explicit empty state`.

Chromium smoke in `tests/e2e/multisample-zone-map.spec.ts`: `loaded multisample shows export key ranges below the keyboard`. It imports two real synthetic WAVs through the review dialog, assigns roots 60/72, and checks the two ordered, inclusive text ranges.

### Stereo waveform and peak cache

`SmallWaveform` draws every channel in its own vertical lane; the stereo fixture has a left sine and right silence. Mono keeps the previous ceil-step pixel partition, extrema, geometry, colors, backgrounds and marker drawing. Stereo maps the complete clip across both lanes so silence remains visible across the width.

`waveformPeaks.ts` holds a `WeakMap<AudioBuffer, PeakSummary>`. A summary is built once for each identity and reused across marker changes, resizes, rerenders, unmount/remount and Undo. Replaced audio receives a separate summary. Weak keys permit collection with the audio; no global width-indexed cache exists.

Resolution is fixed at **64 frames per leaf bucket**, with a min/max segment tree. Arbitrary pixel ranges query whole cached blocks and scan at most two partial blocks (at most 126 edge frames), preserving exact mono extrema instead of approximating them. After the B1 fix, each channel retains its frame length and two computed Float32 trees with a power-of-two leaf count; no Web Audio-owned channel view is retained. Fresh PCM is fetched once per channel per draw for partial blocks. Tree storage is less than `32 * ceil(frames / 64)` bytes per channel (16 bytes for one block), plus constant object overhead; no PCM copy or per-canvas-width arrays are retained. Cached summary creation is not repeated; partial-edge reads during drawing are intentional. The initial native Chromium acquisition probe was insufficient: Firefox can detach those views. Review finding B1 and the transfer-based regression below supersede that earlier evidence.

Tests in `src/test/components/SmallWaveformPeaks.test.tsx`:

- `draws distinct left sine and right silence peaks in separate channel lanes`: checks per-channel summary extrema and 600 canvas rectangles in two fills, with nonflat left peaks and flat right peaks.
- `preserves every mono rectangle, including short-clip tail columns`: exact equality with an independent copy of the pre-N7a drawing calculation.
- `computes once per buffer across markers, rerenders, resize and remount`: an independent full-builder spy sees one summary build; channel getter accounting distinguishes build reads from fresh per-draw reads; summary identity stays the same.
- `matches the old exact min/max at width %s`: widths 1, 44, 300, 750, 1440 and 2053, including partial buckets and empty tail columns.
- `computes a fresh, different summary when a real trim replaces the buffer`: uses `materializeSlice`, asserts new identity, different extrema and changed canvas rectangles, with one summary computation.
- `recomputes after normalization and renders original cached peaks after real history Undo`: uses `normalizeAudioBuffer`, `reduceHistory` and `appReducer`; checks new processing identity, changed extrema/rendering, then original buffer identity and exact original rendering after Undo.

### Required in-place audio-write audit

Commands used:

```sh
rg -n 'copyToChannel|getChannelData' src --glob '!**/test/**'
rg -n '\.reverse\(|\.fill\(|\.set\(' src/utils src/hooks src/audio src/components --glob '!**/test/**'
```

The getter hits were followed through their aliases and consumers. **No writes to an already state-held AudioBuffer were found.** The audio-channel write sites found are listed below; each writes a newly allocated buffer before return/application, or a private playback copy. Other channel getters are read-only analyzers, displays, encoders or exports. Map `.set()` calls are unrelated to PCM.

| Write site | Destination ownership |
| --- | --- |
| `src/audio/recording/captureSession.ts`: take materialization `copyToChannel` | Newly created take buffer |
| `src/audio/recording/stemCapture.ts`: per-track `copyToChannel` | Newly allocated track buffer |
| `src/utils/nativeAudioDecoder.ts`: decoded `copyToChannel` | New buffer after validation |
| `src/utils/storedAudio.ts`: float restore indexed writes; legacy `.set()` | New restore buffer, before return |
| `src/utils/op1DrumPresetParser.ts`: 16/24-bit indexed writes | New per-sample import buffer |
| `src/utils/studioDemo.ts`: synthesis indexed writes | New mono demo buffer, before application |
| `src/utils/audio.ts`: normalization and loop-end trim indexed writes | New normalized/cut buffers |
| `src/utils/audioBufferSanitisation.ts`: finite-value indexed writes | New clean buffer; original only read |
| `src/utils/audioBufferConversion.ts`: downmix indexed writes; stereo `copyToChannel` | New mono/stereo buffers |
| `src/utils/audioSlicing.ts`: `materializeSlice` `copyToChannel` / fallback `.set()` | Newly allocated slice |
| `src/hooks/useAudioPlayer.ts`: selected/reversed playback indexed writes | New playback/reverse buffers; source only read |
| `src/components/common/WaveformZoomModal.tsx`: preview `copyToChannel` / fallback `.set()` | New private preview buffer; `crossfadeLoopChannels` copies input arrays |

`captureProcessor.ts` also zero-fills worklet output arrays; these are audio-render outputs, not project AudioBuffers. `projectHistory.selectEditableProject()` preserves immutable asset references; Undo applies the previous snapshot. The required stop for in-place state mutation was therefore not triggered.

## Export byte identity

A temporary copy of `git show 9ed3cce:src/utils/patchGeneration.ts` was loaded alongside the current generator, using the same real dependencies and encoders. Three complete ZIP byte arrays were compared for exact equality with Date pinned to `2026-12-01T00:00:00Z` (ZIP timestamps are otherwise variable). No export-file contents were normalized or excluded. The temporary source/test were removed after the comparison.

`src/test/utils/N7aExportIdentity.test.ts` permanently checks those base archive SHA-256 hashes and asserts generated `patch.json` low/high ranges equal the shared function. Fixtures use deterministic 8-frame, mono, 8 kHz PCM16 audio; this is bounded fixture evidence, not exhaustive device-format coverage.

| Fixture | Full base/head ZIP SHA-256 |
| --- | --- |
| Gaps `[84,36,60]` | `6591d80e98c1902f178f44b17a5162b6209ca4996ec43aa67c2b46d23d5805c8` |
| Adjacent `[61,60]` | `31f308c6cc2e3702e5ce8c2bcddb7093a3c3f28b04807a4671d65decbaa13373` |
| Single `[60]` | `f908b464b058be0418f5bbd8fccca522493e483934ea343f8767f7bbd105a104` |

Existing `patchGeneration.test.ts` and `multisampleZones.test.ts` also pass unchanged. No export function extraction was needed.

## Test integrity, process and deviations

- Tests were committed first per concern. The initial red runs failed before collection because the new map/peak modules did not yet exist; they were not behavioral red runs. After the peak implementation, the stereo test caught incomplete silent-tail coverage (1 failed / 10 passed); full-width stereo partitions fixed it without an assertion change. All 11 then passed.
- The first `npm run check` reached unit tests: 17 failed / 1657 passed, all failures in `MultisampleTool.test.tsx` because its existing audio mock omitted `midiNoteToString`. The only existing-test edit adds that real export via `importOriginal`; its original two mocked fields and every assertion are unchanged. This is the sole fixture completion. The affected three files then passed 34/34 tests.
- No existing assertion was changed, deleted, skipped or weakened. No baseline was updated. No dependency, workflow, GRAPH or STATUS changes.
- `npm run format:check` reported four pre-existing, unchanged files: `src/test/components/MultisampleFocusWorkspace.test.tsx`, `src/test/components/MultisampleRootConflict.test.tsx`, `src/test/components/UXEditing.test.tsx`, `tests/e2e/studio-design-contract.spec.ts`. Those files are outside this change and were left untouched. Changed TS/TSX files were formatted individually.
- The Max/MSP reference query was attempted as instructed; the tool withheld its generated answer because it could not verify several object names. No Max objects or DSP algorithm were implemented. Display behavior is evidenced by source inspection and tests.
- The lead owns the one cold STANDARDS review and harness handoff logging; this implementation worker started no additional delegate. Vault writes are deferred to the integration owner because the worker is restricted to this worktree and there is no matching project page in the vault.

## Verification — initial candidate `ec10280`

| Gate | Fresh result |
| --- | --- |
| G-local: `npm run check` | Exit 0; 162 test files passed; 1677 tests passed; typecheck, lint, build and PWA verification passed |
| New map smoke (production Chromium) | 1 passed (2.2s), 0 failed, 0 flaky |
| Base/head complete ZIP comparison | 1 test passed, three byte-identical archives |
| Export identity + existing generation/range suites | 24 tests passed, 3 files passed |
| macOS visual: `npm run test:visual -- --update-snapshots=none` | 12 passed (38.4s), 0 failed; 12/12 baseline file hashes unchanged |
| Exact mono/visual preservation probe | 12 passed (38.7s) with threshold 0 and maxDiffPixels 0, including all four Studio Seed captures; zero changed pixels. A temporary configuration tightened the existing screenshot comparison without changing the tests or baselines; it was removed afterward. |
| G-e2e: `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` | Exit 0; 410 passed, 6 skipped, 0 failed, 0 flaky (2.4m) |
| Fork Quality workflow | Run and per-job status supplied in final handoff after this report commit is pushed |

Before browser testing, all 62 pre-existing output files were privately backed up and hashed. All 62 paths and SHA-256 hashes were restored and matched exactly after testing; all 12 baseline hashes also matched. Only named source, test and report files are staged; output, caches, secrets and baseline PNGs are excluded.

## Review round 1 fixes — attempt opps-landing-N7a-4

Base: `ec102805b9c9145ba374121ce5ff1350792388fe`. **Stopped before production changes under the existing-assertion-change rule.** The lead authorized correction of the map's role assertion for S1, but the required B1 change also invalidates three existing waveform read-count assertions. These additional assertion changes need a disposition before implementation. No commits or pushes have been made for this attempt.

### B1 red evidence

Added `redraws identical peaks after previously returned channel views are detached` in `src/test/components/SmallWaveformPeaks.test.tsx`. Its fake buffer returns a fresh PCM copy on every getter call. It creates the summary, captures the rendered sine, transfers every previously returned view's ArrayBuffer with `structuredClone`, verifies their lengths become zero, and redraws. It requires the exact original canvas rectangles and the original summary identity.

Command:

```sh
npx vitest run src/test/components/SmallWaveformPeaks.test.tsx -t 'previously returned channel views are detached'
```

Result on unchanged `ec10280` production code: **exit 1; 1 failed, 11 filtered/skipped, 12 total**. The failure is at exact canvas-rectangle equality: sine rectangles such as y=56.25 become y=150 with height=1 after detachment. No `.skip` was added; the other tests were filtered out for this focused red run. Green evidence is pending implementation.

### Additional assertion changes required by B1 — proposed, not applied

The current tests use audio-channel reads as a proxy for full summary computation. That proxy becomes invalid when current PCM must be fetched once per channel on every draw. Keeping the current assertions would contradict B1; hiding the new reads from the spy would invalidate their evidence.

| Test | Existing assertion | Proposed replacement |
| --- | --- | --- |
| `computes once per buffer across markers, rerenders, resize and remount` | `expect(reads).toHaveBeenCalledTimes(2)` | Assert the full summary builder runs once per buffer, independently from channel getter calls. Assert channel reads equal one per channel for summary creation plus one per channel per draw; retain summary-identity and fixed-resolution checks. |
| `computes a fresh, different summary when a real trim replaces the buffer` | `expect(reads).toHaveBeenCalledTimes(1)` | `expect(reads).toHaveBeenCalledTimes(2)` for this fixture: one summary build and one trimmed-buffer draw. Retain fresh-summary identity, exact extrema and changed-render checks. |
| `recomputes after normalization and renders original cached peaks after real history Undo` | `expect(reads).toHaveBeenCalledTimes(1)` | `expect(reads).toHaveBeenCalledTimes(2)` on the processed buffer: one summary build and one processed-buffer draw. Retain original-buffer/summary identity and exact rendering after Undo. |

The proposed getter counts are derived from the current test render sequence and remain unverified until the fix is implemented. The summary-computation check must remain independently instrumented; replacing it with cache identity alone is not proposed.

### Finding dispositions awaiting the assertion decision

| Finding | Intended fix and evidence | State |
| --- | --- | --- |
| B1 | Cache channel frame length and computed trees only; supply fresh draw-scoped channel data for edge queries; renderer scales from stored frame length. Detachment regression above must turn green; computation-count evidence must remain. | Red reproduced; implementation stopped |
| S1 | Plain map conflict text; retain the parent alert. Correct only the node-owned map role assertion as already authorized; add a full-tool test for exactly one alert per message. | Pending; no assertion changed yet |
| S2 | Name the waveform peak cache in the immutable-assets comment in `projectHistory.ts`. | Pending |
| N2 | Format invalid roots as raw `Root ${String(root)}`; stable NaN-safe ordering. Add invalid-root and ordering tests. | Pending |
| N3 | Use index plus message for the map's message keys; leave the parent message keys unchanged. | Pending |
| N5 | Memoize map-derived data over zones and note mapping. | Pending |
| N1 / N4 | Leave ZIP hashes and mono/stereo scaling unchanged; only a hash-regeneration comment is permitted. | Unchanged |

No new full gates or CI run were started for this stopped attempt. The earlier gate and CI results in this report cover `ec10280` only. Baseline PNGs, output files, production code, GRAPH, STATUS, workflows and all existing assertions are untouched. Only this report and the added red regression test are modified, both uncommitted.

### Lead authorization and implementation — attempt 4 continuation

The lead authorized correcting the three node-owned getter-count assertions. All three were added by N7a, and the B1 review disposition requires their correction; the lead explicitly classified this as a **lead-approved correction of node-owned assertions, not an existing-assertion change**. The lead also required independent full-builder counts in every lifecycle test.

Implemented locally:

- **B1:** `waveformPeakSummary.ts` contains the pure full builder, enabling an independent `vi.spyOn` in all three tests. Cached channels now contain only frame length and computed trees. `SmallWaveform` reads fresh channel data once per channel per draw and uses stored frame lengths. `queryPeaks` uses only the draw-scoped data for partial blocks. No Web Audio-owned channel view is cached.
- **B1 green evidence:** `npx vitest run src/test/components/SmallWaveformPeaks.test.tsx` exited 0, **12 passed**. This includes the required detachment regression, whose earlier red run failed on unchanged `ec10280`.
- **Builder/getter counts, observed green:** rerender/resize/remount: one build and 10 getter calls (2 build reads plus 2 channels × 4 draws); trim: one trimmed-buffer build and 2 getter calls (build + draw); normalize/Undo: one processed-buffer build and 2 processed-buffer getter calls (build + draw), exactly one original-buffer build, and no additional build on Undo. All identity, extrema and render-equality assertions remain.
- **S1:** the map now renders plain conflict text and the parent alerts are unchanged. The node-owned map assertion now requires no alert role and retains the specific conflict/names checks. A new full-tool test checks exactly one alert per conflict message.
- **S2:** the immutable-assets comment in `projectHistory.ts` now names the waveform peak cache as a dependent.
- **N2:** invalid roots render raw `Root ${String(root)}` without note conversion. Sorting puts NaN after numeric roots, with source-index tie breaking. Six invalid-root cases and the stable-order test passed in the focused run.
- **N3:** map message keys use index plus message. The duplicate invalid-message test passed without React key warnings. Parent message keys are unchanged.
- **N5:** map derivation is memoized over `[zones, mapping]`; its new test verifies reuse and invalidation.
- **N1/N4:** only the permitted hash-regeneration comment was added. Hash expectations and mono/stereo x-scaling are unchanged.

After these changes, the four-file focused command covering waveform, map, full tool and export identity exited 0: **4 files, 48 tests passed**. The earlier map red run was **11 failed / 22 passed** and covered the actual alert, invalid-root, key and memoization defects.

### STOP — two verification failures from an expanded test fixture

After the 48-test green run, the worker expanded the new full-tool alert test from one conflict pair to two (roots 60 and 72). Its expected-message helper was still hand-written as `root === 60 ? 'C3' : String(root)`, so it expected the wrong note name for root 72. Production uses `midiNoteToString` correctly. No assertion needed changing.

The worker incorrectly launched G-local before inspecting the focused failure:

1. `npx vitest run src/test/components/MultisampleTool.test.tsx src/test/components/MultisampleZoneMap.test.tsx`: exit 1; **1 failed / 32 passed**. The new full-tool assertion expected one matching alert but matched zero for the incorrectly formatted root-72 message.
2. `npm run check`: exit 1; **1 failed / 1687 passed**, 1 failed / 161 passed test files. It failed at the same new fixture assertion. Typecheck and lint completed before unit tests.

This triggers the explicit two-failure stop condition. The worker had already corrected the new fixture helper to call `midiNoteToString(root, defaultState.midiNoteMapping)` while the full run was active; that correction is **unverified** and left uncommitted. No further tests, build, visual run, push or CI run were started after observing the second failure. This is a worker sequencing error, not a production alert regression or permission limitation.

Local, unpushed commits for the round: `7b495fa` (B1 red test), `cfcc752` (B1 fix and independent counters), `ba90174` (immutability/hash comments), `2b7a857` (map regression tests), `a9902ca` (map fixes). The report and new fixture-helper correction remain uncommitted. Full gates, unchanged visual pixels, and CI for these local changes are not established. Baseline PNGs, output, workflows, GRAPH and STATUS have not been modified by this attempt. Resume requires a disposition of the two-failure stop; the next action is to verify the corrected fixture, then run the full gates.


### Authorized resume and fixture correction

The lead reviewed and accepted the uncommitted full-tool fixture correction as node-owned: the expected-message callback now calls `midiNoteToString(root, defaultState.midiNoteMapping)` instead of its root-60-only hand-written formatter. **Every assertion is unchanged.** The sequencing slip was that G-local started before the focused failure was inspected. It had no consequence beyond the redundant failed verification; no output, baseline or production behavior was affected by the fixture error.

The lead authorized resumption with the revised stop condition: stop on any baseline change, any assertion change beyond those already approved, or a third failure of the same check. Before any further implementation or broad verification, the required three-file command was run:

```sh
npx vitest run src/test/components/MultisampleTool.test.tsx src/test/components/MultisampleZoneMap.test.tsx src/test/components/SmallWaveformPeaks.test.tsx
```

**Exit 0: 3 files passed, 45 tests passed.** The corrected full-tool test covers two distinct conflict messages and requires exactly one alert for each. This fixture correction and report update are committed together before the full gates, as directed.

| Finding | Green evidence after authorized resume |
| --- | --- |
| B1 | `redraws identical peaks after previously returned channel views are detached`; all 12 waveform tests pass. All three lifecycle tests independently spy on `buildPeakSummary`, with getter counts 10 / 2 / 2 and no new original-buffer build after Undo. |
| S1 | `announces each conflict exactly once in the full tool while keeping map text visible`; two conflicts, one alert each. The map conflict test also requires no alert in the map. All 18 full-tool tests pass. |
| S2 | Comment-only dependency documentation in `projectHistory.ts`; no behavior changed. |
| N2 | `prints invalid root %s without note-name conversion` (six cases), and `sorts numeric roots before NaN and preserves source order for ties`. |
| N3 | `keeps duplicate invalid-root messages without colliding React keys`. |
| N5 | `memoizes export derivation until zones or note mapping change`. All 15 map tests pass. |
| N1 / N4 | Only the allowed hash-regeneration comment changed; hash values and mono/stereo scaling remain unchanged. |

Full gates and CI for the final review-fix candidate follow this checkpoint. Earlier gate counts above remain evidence for the earlier candidate until the fresh results below are recorded.


### Review round 1 fixes — final verification receipt

**All requested B1, S1, S2, N2, N3 and N5 fixes are implemented and verified.** The earlier assertion stop and fixture stop are superseded by the lead's recorded dispositions and this green evidence. N1 has only the permitted regeneration comment; N4 scaling is unchanged. Cold STANDARDS re-review remains the integration lead's next step; acceptance is not claimed here.

Final verified **implementation head SHA**: `8094c899d994b6e7011a84d120dfcccec6ea7859`.

This report-only closeout records that implementation candidate. Its subsequent documentation commit does not alter implementation or tests; the final branch SHA and its CI receipt are supplied in the handoff, avoiding a self-referential commit hash in this file.

| Gate | Result on the implementation candidate |
| --- | --- |
| Required three-file focused run | Exit 0: 3 files, 45 tests passed |
| `npm run check` | Exit 0: 162 test files, 1688 tests passed; typecheck, lint, build and PWA verification passed |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` | Exit 0: 410 passed, 6 skipped, 0 failed, 0 flaky (2.3m) |
| `npm run test:visual -- --update-snapshots=none` | Exit 0: 12 passed (38.7s); all 12 baseline file hashes unchanged |
| Exact-pixel probe | Exit 0: 12 passed (38.3s), threshold 0 and maxDiffPixels 0, including all four mono Studio Seed captures; zero changed pixels. Temporary configuration removed. |
| Output preservation | All 62 pre-existing paths and SHA-256 hashes restored exactly; output remains unstaged |
| Export identity | All three original full-ZIP hashes still pass within G-local; generator and export-range policy unchanged |

CI: [Quality run 48739369909](https://github.com/sscommander79/op-patchstudio/actions/runs/48739369909), **completed / success / attempt 1**, bound to the full implementation SHA above. No CI rerun was used.

| CI job | Result |
| --- | --- |
| `quality-and-chromium` | Success, including production Chromium, toolbar stability, storage integration, dev-origin recovery, synthetic recording, guided multisampling and OP-XY stem recording |
| `macos-visual` (self-hosted) | Success |
| `browser-regressions (firefox, firefox)` | Success |
| `browser-regressions (webkit, webkit)` | Success |
| `browser-regressions (Mobile Chrome, chromium)` | Success |
| `browser-regressions (Mobile Safari, webkit)` | Success |
| `scheduled-browser-matrix` | Skipped as designed for a push |

Green evidence per finding is in the preceding table and remains covered by the full gates. The approved fixture correction has no changed assertion and no production consequence. Source changes are restricted to the waveform cache/renderer, map, immutable-assets comment, associated node tests and this report. No baseline, workflow, dependency, GRAPH or STATUS changes were made.
