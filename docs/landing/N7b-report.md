# N7b — discovery STOP and minimal proposal

Attempt: `opps-landing-N7b-1` · Tier: Gated · Date: 2026-12-11

**STOPPED before product changes. N7b is not implemented or accepted.**
Discovery was performed on `harness/studio-landing` at
`fca5255ffd2c18646ac589960f607a0e7d451b1f`. This report is the only added file.
The integration owner retains the SPEC and STANDARDS review handoffs.

## Stop conditions found

1. Neither instrument has batch sample selection. Choosing a batch target and
   placing controls requires the product decision explicitly reserved by the brief.
2. Undo history is not persisted. `RESTORE_SESSION` explicitly clears it. Meeting
   reload-plus-Undo acceptance requires a persistence contract change, which this
   attempt is forbidden to make without a revised scope.
3. Export preflight does not measure audio payload bytes. It estimates complete
   audio-file size, including an assumed 44-byte header. The specified shared
   payload-byte basis does not exist yet. Reusing that estimate cannot meet N7b.
4. Export rate, depth and channels are global per instrument. There is no existing
   per-sample export override to apply or persist a heterogeneous fit plan.

These findings trigger the brief's discovery stop rule. No implementation, test
assertion change, persistence change, baseline update or budget change was made.

## Discovery facts and source evidence

### Selection and control locations

- Drum selection is one index: `src/components/drum/DrumTool.tsx`,
  `selectedSampleIndex`; `DrumSampleTable.tsx` accepts one `selectedIndex` and
  `onSelectSample(index)`. It also keeps one sample for the waveform dialog.
- Multisample selection is one index: `src/components/multisample/MultisampleTool.tsx`,
  `selectedIndex`; `MultisampleFocusWorkspace.tsx` accepts one `selectedIndex` and
  `onSelect(index)`. `included` controls device-export membership, not batch
  processing selection. Multi-file upload is also not batch editing selection.
- Existing places to reuse are each instrument's Advanced settings, the shared
  `AudioProcessingSection.tsx`, Carbon controls and `AccessibleDialog.tsx`.
  No new navigation is necessary.

### Existing audio processing and state replacement

- `src/utils/audio.ts`: `normalizeAudioBuffer()` copies channels into a new buffer;
  `calculatePeakNormalizationGain()` computes gain; `applyLimiter()` renders an
  offline buffer; `cutAudioAtLoopEnd()` copies a shortened buffer with existing
  loop-end padding, returning the input when no cut applies; `convertAudioFormat()`
  handles downmix, resampling, gain/normalization and optional limiting.
- `audioBufferConversion.ts` supplies resampling and stereo arithmetic-mean
  downmix. Some conversion no-ops return the input. These helpers are not existing
  silence-trim, fade or DC-removal batch operations.
- Current waveform trimming changes in/out/loop metadata through
  `WaveformZoomModal.tsx`; it is not threshold-based silence removal.
- `src/context/AppContext.tsx`: `UPDATE_DRUM_SAMPLE` and
  `UPDATE_MULTISAMPLE_FILE` merge supplied updates into new sample records.
  A replacement `audioBuffer` can travel through these actions. Multisample
  root/inclusion updates additionally use the zone validator.
- `projectHistory.ts` retains immutable AudioBuffer/File references and clones
  metadata. `BATCH_EDIT` reduces multiple actions as one history step. This is an
  available atomic-apply mechanism, not evidence that N7b is implemented.
- N7a's cache is keyed by AudioBuffer identity. Its STATUS notes require immutable
  assets, including around auditioning and detached channel views. New cleanup
  functions must allocate new buffers, including their defined no-op cases.

### History, reload and exact audio

- `src/utils/projectHistory.ts`: `HISTORY_ENTRY_LIMIT = 100` and
  `HISTORY_ASSET_BYTES = 128 * 1024 * 1024`. The bound counts past, future and any
  open group, with assets deduplicated by object identity and current assets
  excluded from retained-history bytes. Old past entries are removed first,
  then future entries; an oversized group can also lose its retained snapshot.
- `createHistory()` creates empty `past` and `future`; `reduceHistory()` explicitly
  returns `createHistory(next)` for `RESTORE_SESSION`. The context owns this
  history outside `AppState` and supplies only `history.present` as state.
- `sessionStorageIndexedDB.ts::saveSession()` snapshots AppState through
  `projectSerialization.ts::createProjectSnapshot()` and `serializeProject()`.
  Those records contain current settings and current audio only, with no history
  stack, historical audio references or active edit group.
- Current audio is **not** saved as lossy device PCM. `storedAudio.ts` writes a
  24-byte OPAS header and planar Float32 samples, rejecting non-finite input. It
  reads Float32 back directly into an AudioBuffer. Source File bytes are retained
  separately when available. Thus current finite Float32 audio has a lossless
  storage path; missing historical state is the reload-Undo blocker.
- Existing tests inspected, **not executed in this attempt**:
  `durableStorage.test.ts` — `round-trips current audio exactly with source metadata
  and editable state`, `validates audio payload bounds, keeps both channels exact
  and reads legacy JSON/raw bytes`, and `reuses immutable audio encoding across
  settings saves and encodes a replacement buffer separately`.
  `projectArchive.test.ts` — `round trips sparse and overflow samples, exact stereo
  audio, settings, unknown imports and source bytes`, including signed zero.
  These do not prove reload-Undo for N7b.
- Retaining the imported File alone cannot restore the exact pre-operation decoded
  buffer in general, especially after prior edits or a resampled import. Historical
  decoded Float32 assets must be retained to satisfy the stated identity criterion.

### Budget and real export path

- `src/utils/audio.ts` has private `PATCH_SIZE_LIMIT = 8 * 1024 * 1024`;
  `isPatchSizeValid(bytes)` compares against it. `constants.ts` separately exposes
  the same number as `AUDIO_CONSTANTS.PATCH_SIZE_LIMIT`: **8,388,608 bytes**.
  Neither value was changed.
- `deviceExportPreflight.ts::buildDeviceExportPreflight()` calculates
  `estimatedBytes` as the sum of `44 + frames * channels * ceil(depth / 8)`.
  Its text explicitly describes an estimate of complete exported audio files.
  `ExportPreflight.tsx` displays that estimate. It does not call the above budget
  predicate or measure an export's data chunks. `calculatePatchSize()` in
  `audio.ts` is also a formula including a header.
- `patchGeneration.ts::generateDrumPatch()` and `generateMultisamplePatch()` are
  the actual ZIP-producing paths. Their private `exportDrumAudio()` /
  `exportMultisampleAudio()` run conversion and call
  `audioExport.ts::exportAudioBuffer()`, then put encoded audio blobs and
  `patch.json` into the ZIP. Drum export membership must match the preflight's
  include-unassigned choice; multisample uses the included zone set.
- WAV uses `wavExport.ts::audioBufferToWav()`; AIFF uses
  `aiffExport.ts::audioBufferToAiff()`. WAV may contain SMPL metadata, so subtracting
  a fixed 44-byte header from a Blob is not valid payload measurement. 12-bit WAV
  is quantized into a 16-bit container and does not save payload bytes over 16-bit.
- A conforming measurement must generate the real export, read its actual WAV
  `data` or AIFF `SSND` sample-data bytes, and sum those bytes. Exclude ZIP
  compression, patch JSON, container headers, padding and SSND offset/block fields.
  No fit has been measured during this discovery-only attempt.

### Export settings

- `AppContext.tsx` defines `sampleRate`, `bitDepth`, `channels`, `audioFormat` and
  normalization settings on `drumSettings` / `multisampleSettings`.
  `DrumSample` / `MultisampleFile` have source metadata, not export overrides.
- `AudioFormatControls.tsx` offers rate 0 (Original), 44100, 22050, 11025;
  depth 0, 24, 16, 12, 8; channels 0 (Original) and 1 (mono). Defaults in
  `defaultSettings.ts` are 44100 / 16 / 2 for both modes.
- `usePatchGeneration.ts` passes one rate/depth/channel tuple to the whole export.
  Original rate is blocked for accepted resampled imports. N5's float-to-PCM and
  explicit fallback-rate rules must survive any new per-sample plan.

## Minimal proposal for the integration owner

Recommended: preserve N7b's acceptance and explicitly authorize these limited
extensions before redispatch. This is a proposal, not an approved implementation.

1. **Batch scope and UI:** reuse Advanced settings for a Processing entry opening
   the existing dialog pattern. Inside it, use Carbon checkboxes for loaded samples,
   initially checking the focused sample, plus Select all. This makes a selected
   set explicit without changing either workbench's focus model. Put threshold,
   pre-roll, fade lengths/curve and DC removal in that dialog. Reuse the existing
   export preflight dialog for Fit to size and its per-sample preview/Apply action.
2. **Persistence:** permit an additive, versioned session/history contract that
   atomically stores the settled current snapshot, bounded past/future snapshots
   and deduplicated immutable Float32 assets, preserving the 100-entry / 128-MiB
   policy and revision-conflict safeguards. Persist per-sample export overrides
   with their owning sample. Preserve old-session loading with empty history and
   do not rewrite legacy data merely by reading it. Review archive/library handling
   and version compatibility explicitly. Reuse OPAS; no audio-payload codec change
   is proposed. This still changes persisted session structure and needs authority.
3. **Shared measurement:** keep the device budget at 8,388,608 bytes, authorize
   shared actual-export payload measurement for preflight and fitting, and expose
   per-sample export overrides in the existing generator path. Do not substitute
   a decoded-buffer estimate or container Blob size.
4. **Deterministic search proposal:** start with the permitted current settings,
   then lower rate through 44.1 / 22.05 / 11.025 kHz without upsampling, then convert
   stereo to mono, then reduce depth through supported lower depths. Within each
   stage use stable exported sample order, measuring the full real export after
   each candidate. This preserves stereo and depth until rate reductions are
   exhausted; it is a simple explicit policy, not a claim of perceptual optimality.
   Skip a 12-bit candidate when its measured payload gives no reduction. State how
   sources below 11.025 kHz are handled before implementing; do not silently upsample.
   Stop at the first fitting candidate. If even the minimum permitted candidate
   exceeds budget, report measured minimum minus budget as the shortfall; dispatch
   nothing and create no history entry. Recheck candidate state before atomic apply.

If persistence expansion is not authorized, the acceptance must instead explicitly
limit Undo to the current session. That alternative weakens the supplied objective
and was not taken here. The owner must settle the scope before implementation.

## Acceptance proof still required after authorization

No N7b tests were added or run. Future proof must include generated-signal numeric
tests for silence threshold/pre-roll boundaries, linear/equal-power fades and
per-channel DC means below 1e-4; exact input-channel preservation for each operation;
every-channel Float32 identity after Undo; save/reload/Undo identity for both modes
within both history limits; deterministic fit plans; actual post-apply exported
payload at or below budget; and impossible-fit shortfall with byte-identical state
and unchanged history. Applying a batch or fit must undo in one step. Verify N7a
peaks update on replacement and return to the correct original summary on Undo.

## Verification and deviations

| Gate | This attempt |
| --- | --- |
| G-local: `npm run check` | Not run: discovery STOP before implementation. No pass/count claimed. |
| G-e2e: production Chromium | Not run: discovery STOP. No pass/fail/flaky counts claimed. |
| macOS visual: `npm run test:visual` | Not run. No baseline files edited. |
| Push / Quality workflow | No commit or push in this stopped attempt; no new CI run or job statuses. |
| SPEC / STANDARDS | Pending integration-owner handoff; no review claimed. |

No behavioral red/green run exists because implementation stopped before tests.
No assertions changed, fixtures completed, source files edited or package upgrades
made. No output files were written by tests (none ran), and the pre-existing
untracked `output/` directory was left untouched. GRAPH and STATUS were read only.
The shared vault has no matching OP-PatchStudio page; this worker did not create
one or edit files outside its assigned worktree. The integration owner can record
the checkpoint. The local Max/MSP reference query was requested before any DSP
implementation; this report's blockers rely on repository source inspection.

Visual impact is not established: no candidate UI exists. The proposed entry point
must be checked against `tests/visual/studio-visual.spec.ts` (launch, empty drum and
seeded drum at both sizes/themes). Any pixel change to its macOS baselines remains
a STOP; no baseline update is authorized by this proposal.

## Recommended N8 manual device checks (after implementation)

1. Export processed drum and multisample presets with distinctive stereo channels.
   Transfer to OP-XY; audition every processed pad/key range and an untouched control.
   Verify mapping, pitch, stereo orientation, trim attack/pre-roll and sample ends.
2. Audition both fade curves at short and long settings; check smooth attacks/tails,
   clicks, and that loop start/end/crossfade metadata still matches trimmed audio.
   DC-removal correctness is established numerically on the host; on device listen
   for unexpected clicks or level changes against the matching source.
3. Undo, export, reload the saved session, Undo again and export; verify original
   playback and mappings. Host tests must separately establish exact Float32 identity.
4. Apply a fit plan spanning the offered rates, mono and effective bit depths;
   verify displayed per-sample choices and measured total payload, transfer the
   exact exported preset, and audition all regions for pitch/duration and acceptable
   reduced-quality sound. Cover WAV and AIFF if both remain supported by fitting.
5. Undo fitting in one step, export again, and confirm restored settings/playback.
   Try an impossible fit: confirm the explicit byte shortfall, unchanged samples,
   unchanged Undo availability and no accidental download or transfer.
6. Bind these observations to N8's exact candidate SHA through the landing PR,
   as required by the graph; host gates do not constitute device acceptance.
