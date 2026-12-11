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

Resolution is fixed at **64 frames per leaf bucket**, with a min/max segment tree. Arbitrary pixel ranges query whole cached blocks and scan at most two partial blocks (at most 126 edge frames), preserving exact mono extrema instead of approximating them. Each channel retains its read-only PCM view and two Float32 trees with a power-of-two leaf count. Tree storage is less than `32 * ceil(frames / 64)` bytes per channel (16 bytes for one block), plus constant object overhead; no PCM copy or per-canvas-width arrays are retained. Cached summary creation is not repeated; partial-edge reads during drawing are intentional. A native Chromium acquisition probe retained the channel view after starting an AudioBufferSourceNode (1024 frames and the same 0.25 sample); this is supporting evidence, not a cross-browser guarantee.

Tests in `src/test/components/SmallWaveformPeaks.test.tsx`:

- `draws distinct left sine and right silence peaks in separate channel lanes`: checks per-channel summary extrema and 600 canvas rectangles in two fills, with nonflat left peaks and flat right peaks.
- `preserves every mono rectangle, including short-clip tail columns`: exact equality with an independent copy of the pre-N7a drawing calculation.
- `computes once per buffer across markers, rerenders, resize and remount`: a channel-data spy sees exactly one read per channel during summary creation; summary identity stays the same.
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

## Verification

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
