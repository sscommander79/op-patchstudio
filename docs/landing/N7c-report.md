# N7c — existing-preset checker

Initial build: `opps-landing-N7c-2`, base `91ce1ee0b46308fb9b15cae13540754e7e4ca704`.
Current review-fix attempt: `opps-landing-N7c-5`, base `32123755cec6d0fe299ac8792d1ee9f1df7f21ba`.
Branch `harness/studio-landing`; security-related, Gated. Implementation family: OpenAI.

The checker is implemented beside `import patch.json` in both instruments, within **Preset
and performance settings**. One shared AccessibleDialog offers ZIP and folder pickers,
progress, errors followed by warnings, stable problem codes and paths. It never imports,
repairs, saves or modifies the selected preset. One always-mounted live status region changes
text; the controls remain mounted throughout checking. Close/Escape restores the opener.
File-picker Tab navigation is explicit within this dialog for Safari; AccessibleDialog retains
Escape and modal boundary ownership.

**Candidate status:** implemented and locally verified as recorded below; final production source
is `9c2388a2e8761a71892707e3e7ca2a6cdff98da7` (subsequent commits change tests/report only). Cold SPEC/STANDARDS security
reviews and final fork Quality completion belong to the integration lead. This report does not
claim node acceptance before those results. The worker does not watch CI/PRs after handoff.

## Review round 1 fixes

Attempt `opps-landing-N7c-5`. The lead reported cold security reviews by `claude-opus-4-8`
on head `32123755cec6d0fe299ac8792d1ee9f1df7f21ba`:
SPEC **0 BLOCKER / 2 SHOULD-FIX / 2 NICE-TO-HAVE**;
STANDARDS **0 BLOCKER / 0 SHOULD-FIX / 3 NICE-TO-HAVE**.
This worker verified the findings against source and applied the fixes; it did not perform or
attest those independent reviews. The changed version needs the lead's fresh review disposition.

### Exact revision binding (SPEC N1)

- Final application-code commit: **`9c2388a2e8761a71892707e3e7ca2a6cdff98da7`**.
- Final application-and-test build head: **`a77e11273523fa03422518eb77c67b03fa4149a3`**.
- Final report-only head is named by the unique Git revision
  **`:/^docs: close opps-landing-N7c-5 review fixes`**. Its resolved full SHA is published in the
  worker handoff and the fork Quality run's `headSha`. The report cannot embed its own commit
  hash without changing that hash; this exact commit-message selector avoids that circularity.

### Findings, fixes and red/green evidence

| Finding | Fix / disposition | Tests and evidence |
| --- | --- | --- |
| SPEC S1: drum citation implied rejection | Classification stays **error**. Message and rule table now say the app writes at most 24 drum regions and silently drops extras using `generateDrumPatch`'s `.slice(0, 24)`; >24 regions did not come from that export path, and device behaviour is unverified. Export was not changed. | `explains that drum export drops regions beyond 24 while retaining the error classification`: **1 red → 1 green**. Old text failed the export-writes-at-most-24 assertion; new text passes it and the dropped-extras/unverified assertions. |
| SPEC S2: inversion test also violated MIDI bounds | Added an isolated `lokey: 60, hikey: 50` case. Removed only `|| Number(low) > Number(high)` temporarily; the test failed with no key-range problem. Restored the source **byte-for-byte**, verified SHA-256 `4b9f8c3470840e9e350a1739c1895a818ccd77f96d6db06af8bf331e5623fdf6`, then ran the selected tests green. | `reports inversion with both MIDI keys in range`: **1 expected mutant failure**, then **3 green** together with `reports inverted keys` and `reports out-of-range keys`. The inversion clause is unchanged in the final code. |
| SPEC N2: drum key invariant source missing | Rule table now cites `generateDrumPatch`: each assigned pad writes `lokey === hikey === 53 + sampleKey` (one MIDI note per region). No new export or checker compatibility rule was introduced. | Static verification of the existing generator assignment; S2 tests pin the checker's ordering behavior. |
| STD N1: different missing samples / bad regions collapsed | Missing-file diagnostics now use canonical referenced paths; key-range and marker diagnostics also distinguish region index. Retain at most **128 records plus one summary**, prioritize errors over warnings, and report the exact omitted count by severity. Deduplicate before counting omitted problems. The read-only UI shows “Showing 128 problems” and “and N more”. | **6 red → 6 green**: `reports three distinct missing samples by their referenced paths`; `keeps two inverted key ranges for the same referenced sample distinct`; `keeps two inverted marker ranges for the same referenced sample distinct`; `caps retained problems at 128 plus an exact and N more summary without counting duplicates twice`; `retains errors ahead of warnings at the output cap and counts evicted warnings`; UI `shows the retained count and and N more summary when diagnostics are capped`. |
| STD N2: exact byte-boundary acceptance missing | Added real native raw-deflate streams, with no injected small budget: exactly **268,435,456 bytes accepted**, **268,435,457 rejected**. A temporary `>` → `>=` mutation made the at-limit case fail, proving boundary sensitivity. Restored the budget module byte-for-byte; SHA-256 `b1486e97f956d05666d58c0ed2778570b14481ff8e01c30eee9b843d80111e61`. Production byte-budget code is unchanged. | `accepts exactly 268435456 actual raw-deflate output bytes`: **1 expected mutant failure**. Both that test and `rejects 268435457 actual raw-deflate output bytes` then passed (**2 green**). The existing shared-budget +1-byte rejection test remains intact. |
| STD N3: full declared audio-data region is streamed | **Owner-list limitation retained, not changed.** The scanner streams/discards the whole declared sound-data extent to establish that its bytes exist. This is bounded and does not decode audio, but checking large audio is still proportional to the declared data region. | Existing real-byte, hostile-extent and cancellation tests remain in the full suite. No read-shortcut or decoder was introduced. |

Node-owned fixture correction, explicitly authorized for S2:
`reports inverted keys` changed from `lokey: 128, hikey: 127` to `lokey: 60, hikey: 50`;
the `key-range` assertion is unchanged. Added `reports out-of-range keys` with the old 128/127
fixture, preserving that independent bound check. No pre-N7c assertion was edited, skipped,
deleted or weakened. New diagnostic tests cover two bad regions referencing the **same** sample,
not only separate filenames.

The output cap limits retained diagnostic text and DOM rows, not scanning or verification.
The distinct-problem identity set remains bounded by the existing 512-entry / 2 MiB JSON /
100,000-value input limits; omitted diagnostics are counted without retaining their messages.
Omitted errors make the summary an error. Later errors can displace retained warnings, and those
evicted warnings are included in the omitted count. UI list keys distinguish repeated sample paths.

### Current round verification

| Gate | Result |
| --- | --- |
| Focused checker and UI units | **87 passed**, 3 files, 0 failed |
| G-local `npm run check` | Exit 0 on `a77e112`: **1,834 passed, 171 files**; typecheck, lint, build and PWA verification pass |
| Full production Chromium | `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium`: **417 passed, 6 unchanged conditional skips, 0 failed, 0 flaky** (2.4 min) |
| Checker smoke, all five profiles | `PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/n7c-preset-checker.spec.ts --workers=1`: **15 passed**, 0 failed, 0 flaky; Chromium, Firefox, WebKit, Mobile Chrome and Mobile Safari |
| macOS visual project, snapshots disabled | `CI=1 npx playwright test --config=playwright.visual.config.ts --update-snapshots=none`: **12 passed**, 0 failed, baseline PNGs unchanged (42.6 s) |
| Fork Quality on final head | Pending push; every applicable job must be green before acceptance |
| Fresh security review / node acceptance | Pending lead disposition; no acceptance claimed by this worker |

Prior run `48921905964` had a Mobile Chrome infrastructure failure, reported by the lead:
`packages.microsoft.com` returned apt HTTP 403 / “repository ... no longer signed” during browser
dependency installation. This attempt's push starts a fresh run. The authorized contingency is
one retry of that failed job only if the same infrastructure failure recurs; a second such failure
is a STOP. No workflow file is changed. Delegated-child CI monitoring returns to the integration lead.

Generated-output preservation used a fresh private backup and SHA-256 inventory for this
attempt. Restored **48** screenshot outputs rewritten by the full suite, then verified all
**62** original file hashes. The pre-existing untracked output directory is preserved and never staged.
No export/import/save code, dependency, baseline PNG, GRAPH, STATUS or `.github` file is changed.

## Discovery and settled design

- JSZip 3.10.1 cannot provide bounded central-directory enumeration or prompt browser inflate
  cancellation. The four original probes are retained at the end as background. The lead
  authorized a replacement; checker input does not use JSZip or a new dependency.
- Existing import UI: `DrumPresetSettings.tsx` / `MultisamplePresetSettings.tsx` call the context's
  `importPresetFile`, ultimately `presetImport.ts::importPresetFromFile` / `validatePresetJson`.
  `jsonImport.ts` supplies the other settings-conversion route. Checker code calls none of the
  mutation/import paths and does not duplicate their state application logic.
- `wavHeader.ts::parseWavHeader` is pure, but does not validate claimed data extents or the N7c
  channel/rate limits. `nativeAudioDecoder.ts::parseNativeAudioHeader` lives with decoders and
  clamps WAV data length to available bytes. `audioFormats.ts::parseAifMetadata`, despite its
  header-only comment, actually calls `decodeAudioAtSourceRate`. These are not checker imports.
  A new fixed-field scanner validates extents without allocating decoded sample arrays.
- Templates are the existing `baseDrumJson` (`drum`) and `baseMultisampleJson` (`multisampler`),
  OP-XY version 4. Both generators write root `patch.json` and sibling sample names. Tests clone
  these templates and generate tiny audio headers/regions, then corrupt one property.
- The lead resolved the rule-source discrepancies: >24 drum regions is an error; >24 multisample
  regions and rates outside explicit conversion targets are warnings; native rate passthrough
  is preserved. Unknown preset types warn and skip schema/audio semantic validation; structural
  input and byte limits still apply. Unreferenced audio warns.

## Architecture and threat model

All modules under `src/utils/presetChecker/` are pure browser utilities with no React,
AudioContext, audio decoder, JSZip or network dependency.

| Module | Responsibility |
| --- | --- |
| `zip.ts` | Bounded Blob slices, EOCD/CD/local-header validation, preserved raw metadata, stored/raw-deflate byte streams and cancellation |
| `paths.ts` | Backslash normalization, NFC, caseless collision keys, absolute/traversal rejection |
| `headers.ts` | Fixed-field WAV/AIFF/AIFC scanner; discard sample payload without decoding; validate actual extents and dimensions |
| `check.ts` | Folder snapshots, bounded JSON, namespace, cross-reference and format-specific preset rules, typed results |
| `types.ts` | Shared limits, byte budget, entries, error and problem types |

Untrusted: ZIP offsets, record counts, sizes, attributes, raw names, JSON values, sample references,
audio dimensions and chunk sizes. Trusted: the browser's Blob byte-delivery contract, native
DecompressionStream implementation and filesystem selection boundary; fixed checker constants.
No allocation uses a claimed decompressed size, sample frame count, channel count or chunk size.
JSON is limited to 2 MiB of actual collected bytes, 32 levels and 100,000 visited values.

### ZIP container bounds

- Input cap: **268,435,456 bytes**. EOCD search reads only the final **65,557 bytes**.
- Every read validates offset/length against actual Blob size; CD metadata fields are validated
  against remaining CD bytes before reading. Names, extras and comments are each bounded by
  their 16-bit field and the validated container extent. Extra fields are walked as bounded TLVs.
- CD entries are read one at a time. The 513th record triggers `entry-limit` before its record is
  read; directories count. EOCD claims never bypass this count. Count inconsistencies below
  that limit are malformed ZIP errors.
- Local names, methods and flags must agree with central records. Non-descriptor local sizes
  and checksums must agree. Compressed-data extents cannot enter the CD, leave the file or
  overlap another referenced local entry.
- Clean errors cover malformed/truncated records, gaps after CD, ZIP64, encryption, multi-disk,
  unsupported methods/flags, invalid UTF-8 and unsupported legacy non-ASCII names.
- All raw name bytes, external attributes, host/method/flags, fixed central/local headers,
  extra fields and entry comments remain available until validation completes. UNIX-host
  symlinks use `(external >>> 16) & 0o170000` compared to `0o120000`.
- Every canonical path is checked for collisions before the file namespace is built. Entries
  are never merged. References use the same canonical and caseless keys. Caseless keys include
  Unicode expansions such as sharp s, preserve dotless i and normalize back to NFC.

### Streaming and cancellation

- Both ZIP and folder inputs use **one shared 268,435,456-byte actual-output budget**.
  Stored reads and compressed input feeds are **at most 65,536 bytes** each.
- Raw-deflate input is fed with backpressure concurrently with output reads. On a byte-limit
  breach, scanner exit or abort, `reader.cancel()` and `writer.abort()` run, feeding stops and
  the feed task settles. Rejections are handled; ignoring callbacks is not the stop mechanism.
- The counted byte budget can overshoot by **one output chunk** because output must first be
  received to measure it. Native inflater output chunk size is browser-controlled, and is not
  promised to be 64 KiB. Native internal work/queuing is outside this JavaScript counter; the
  reader is canceled before another output chunk is requested.
- Audio scanning keeps one actual stream chunk and header buffers of at most **40 bytes**.
  It reads/skips through the declared RIFF/FORM extent to verify claimed sound bytes, then stops
  and cancels. It does not retain sample data or read unnecessary trailing entry bytes. This is
  a metadata/extent check, not a full-audio CRC or payload-integrity verification.
- Unrecognized/non-audio entries are streamed and counted too. On a global byte breach the
  checker stops before later entries. Declared sizes are compared with actual bytes on fully
  drained entries; a consumed audio prefix larger than its declaration is reported as `zip-size`.
- If raw deflate cannot be constructed, ZIP selection reports exactly:
  “This browser can't check ZIP files; choose the preset folder instead”. Folder selection
  continues to work. Public errors become problem records; cancellation propagates to the UI
  request owner, which prevents stale completion after close or replacement.

### Folder boundary (lead-approved acceptance limitation)

The existing `webkitdirectory` pattern supplies `File` objects and `webkitRelativePath`.
Only the first browser-provided ancestor is stripped; the remainder goes through the same
path/collision policy. File bytes are read in bounded slices and counted as received, rather
than trusting a total of declared sizes. The 512-entry limit applies to files the browser
exposes; empty directories are not represented in FileList.

Browsers provide no UNIX mode or lstat/symlink provenance. The UI help explicitly states that
ZIP symlink records are rejected, while folder input trusts the browser's filesystem boundary.
No claim that every browser excludes or rejects original filesystem symlinks is made. This
wording limitation goes to the owner through the lead, as authorized.

Sources: [File folder paths](https://developer.mozilla.org/en-US/docs/Web/API/File/webkitRelativePath),
[File metadata surface](https://developer.mozilla.org/en-US/docs/Web/API/File),
[File System Standard](https://fs.spec.whatwg.org/),
[raw-deflate feature detection](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream/DecompressionStream).
Context7 supplied Streams documentation on pending writes/abort and cancellation; native
behavior was proved by tests rather than inferred from documentation alone.

## Rule-source table

Function paths below are under `src/utils/`. Decoder-bearing aggregate modules are cited as
policy sources, not imported by the checker. General filename-policy parity is tested against
the actual `sanitizeName` function from tests only.

| Rule | Source function(s) | Checker decision |
| --- | --- | --- |
| Explicit conversion rates | `wavExport.ts::audioBufferToWav`, `aiffExport.ts::audioBufferToAiff` | 11025/22050/44100 are explicit targets; other safety-valid native rates warn, never error merely for that list |
| Native passthrough | `exportPlanning.ts::planAudioConversion`, `patchGeneration.ts::exportDrumAudio` / `exportMultisampleAudio` | Preserve native-rate compatibility |
| Bit depths/encoding | `audioExport.ts::getSupportedBitDepths` / `validateExportOptions`, WAV/AIFF encoders, `exportPlanning.ts::exportBitDepth` | WAV PCM 8/12/16/24; AIFF integer 8/12/16/24/32 and encoder float 32/64; Original float routes to PCM24. Unsupported known format/depth is an error; unknown encoding warns |
| Drum region maximum | `patchGeneration.ts::generateDrumPatch` | It writes at most 24 assigned regions using `.slice(0, 24)`; extras are silently dropped, not rejected. A preset with >24 drum regions did not come from this export path; classification remains an error by lead decision, with device behaviour unverified. |
| Multisample region maximum | `patchGeneration.ts::planMultisampleSamples` / `generateMultisamplePatch` | No export cap at 24; >24 warns |
| Filename characters | `audio.ts::sanitizeName`; `patchGeneration.ts::desiredOutputName` | General ASCII letters/digits, spaces, #, hyphen, parentheses and period; sample basenames outside that set error. No new hardware rejection claim |
| Renaming / uniqueness | `audio.ts::generateFilename`; `exportPlanning.ts::allocateUniqueExportNames` | Checker reports existing collisions without renaming |
| Key ranges | `multisampleZones.ts::validateMultisampleZones` / `multisampleExportRanges`; `patchGeneration.ts::generateDrumPatch` | Multisample ranges derive from unique included roots. Drum export assigns one pad MIDI note per region: `lokey === hikey === 53 + sampleKey`. Existing ranges must be ordered integer MIDI values 0–127, without overlap/duplicates; the checker does not regenerate or rewrite them. |
| Frame/marker bounds | `patchGeneration.ts::generateDrumPatch` / `generateMultisamplePatch`; `loopEditing.ts::normalizeSecondRanges` | Actual verified frames must match framecount; sample/loop markers must fit their bounds, with exclusive end and starts before end |
| Archive references | `exportPlanning.ts::validateArchiveReferences`; both patch generators | Missing references error; referenced unknown file formats warn |
| Unreferenced audio | `patchGeneration.ts::planDrumSamples` / `generateDrumPatch` | App can intentionally export extra unassigned audio, so warn |
| Unknown preset type | `baseDrumJson`, `baseMultisampleJson`; `presetImport.ts::validatePresetJson` | Warn that only drum and multisample presets are validated, with no further semantic validation |
| Channels/rate safety | Explicit N7c policy, independent of export/device compatibility | More than 2 channels, nonpositive/invalid rate or >192 kHz errors before header-sized allocation |

Errors also cover unsafe/colliding paths, ZIP symlinks, malformed JSON/container, missing patch,
impossible header extents and exhausted safety budgets. Other unverified encodings/formats and
region/rate cases above remain warnings. Results are stable `{severity, code, path?, message}`
records. Missing files are keyed by canonical referenced path; key-range and marker diagnostics
also retain the region index, so repeated use of one sample does not hide distinct bad regions.
At most 128 diagnostic records are retained, with errors taking priority over warnings, plus one
`problems-truncated` record containing the exact omitted error/warning counts ("and N more").
Duplicate problems do not inflate those counts. The UI reports the shown count and summary,
and groups errors before “Warnings: unverified on device”.

## Acceptance mapped to actual tests

`check.test.ts` = `src/test/utils/presetChecker/check.test.ts`;
`zip.test.ts` = adjacent ZIP boundary tests. Parameterized names below are their expanded cases.

| Acceptance | Tests |
| --- | --- |
| Valid templates and read-only files | `accepts a valid drum template without modifying input`; `accepts a valid multisampler template without modifying input`; `strips only the folder picker ancestor and leaves files byte-identical`; `reports the entries and real bytes checked for a valid preset` |
| WAV/AIFF metadata only | `accepts AIFF header metadata without decoding`; `never imports a decoder or React, creates audio contexts, decodes audio, or uses the network` (recursive module graph plus runtime context/network spies) |
| Missing patch | `reports missing patch.json` |
| Invalid JSON | `reports invalid JSON without crashing`; `contains hostile JSON structures and excessive nesting` |
| Unknown type | `warns for unknown type and skips region validation`; `warns for a non-string preset type without coercing untrusted JSON objects` |
| Missing reference | `reports missing sample` |
| Extra audio | `warns for unreferenced audio` |
| Inverted ranges | `reports inverted keys`; `reports inversion with both MIDI keys in range` (explicit mutation evidence below); `reports out-of-range keys` preserves the prior MIDI-bound coverage |
| Overlap and duplicates | `reports overlap`; `reports duplicate range` |
| Framecount | `reports frame mismatch` |
| Markers | `reports in point`; `reports out point`; `reports loop point`; `rejects a start marker at the exclusive frame endpoint even without an end marker` |
| Rate/depth | `warns for a preserved native rate outside explicit conversion targets`; `reports unsupported WAV PCM depth`; `accepts AIFF header metadata without decoding` |
| >24 regions | `applies the type-specific region limit for drum`; same for `multisampler` |
| Filename policy | `matches general export filename sanitization` |
| Header attacks | `rejects three channels before header-sized allocation`; same for `384 kHz`, `oversized data`, `truncated header`; `rejects truncated AIFF extents` |
| Entry count | `stops at record 513 even when EOCD claims 1, directories included`; `accepts exactly 512 entries`; `rejects folder entry 513 before reading bytes` |
| Actual-byte bounds | `counts actual output despite an understated declared size`; `counts stored bytes and rejects an actual shared byte budget overflow`; `cancels the real raw-deflate reader and aborts the writer above 256 MiB, then stops input`; `counts real folder bytes and stops the shared budget before a later file`; `accepts exactly 268435456 actual raw-deflate output bytes`; `rejects 268435457 actual raw-deflate output bytes` |
| Input cap | `rejects input larger than 256 MiB before slicing` |
| Hostile ZIP structure | `rejects truncated EOCD`, `truncated local header`, `overlapping CD`, `ZIP64 markers`, `multi-disk`, `data after CD`, `CD extends past file`, `metadata length past CD`, `encrypted flag`, `unsupported method`, and inconsistent local name/method/flags; `contains malformed ZIP errors in the public result`; `rejects a truncated deflate stream without throwing from the public API` |
| Paths | `rejects unsafe entry ../evil`, `/evil`, `C:\evil`, and UNC path; `normalizes backslash paths and resolves references in that namespace`; `reports reference traversal`; `rejects folder collisions and traversal after stripping the top folder`; `accepts canonical case-insensitive sample references` |
| Collisions and symlinks | `rejects collisions` parameterizations for two patch.json, case, NFC/NFD and sharp-s expansions; `rejects UNIX symlink attributes` |
| Understated audio entry | `streams a deflated audio header with an understated entry size without trusting it` |
| Feature fallback | `returns a folder alternative when raw deflate is unavailable`; `keeps folder input working without raw-deflate support` |
| UI / focus / status | `PresetCheckerAction.test.tsx`: `checks read-only ZIPs, retains a status node and dialog focus, groups errors before warnings`; `keeps the folder picker working when raw deflate is unavailable and explains the filesystem boundary`; `aborts an in-flight check on close and restores the opening control` |
| Real browser smoke | `n7c-preset-checker.spec.ts`: instrument parameterizations of `existing-preset checker accepts valid ZIP, reports corruption and preserves dialog focus`; `raw-deflate checker cancels above 256 MiB, stops processing and never starts the later entry` |

Fixtures use a tiny independent test-only ZIP writer, existing JSON templates and generated
WAV/AIFF headers. It writes actual CRC fields for ordinary payloads; no large binary fixture
is committed. The >256 MiB bomb is compressed incrementally from repeated 64 KiB zero buffers.
The folder fixture uses a generated File; its real bytes, not its metadata size, exhaust the budget.

## Initial build test-first and failure dispositions (historical)

- ZIP/stream group: **21 red → 21 green**. The initial stubs returned no entries/bytes; record,
  entry-count, actual-byte, cancellation, input-size and feature fallback assertions failed.
- Metadata group: **38 red / 8 initially passing → 46 green**. Each negative problem class,
  hostile-header/path case and folder bound showed a behavioral failure before implementation.
  Positive template cases were then strengthened by a real entry/byte-count regression.
- Dialog group: **3 red → 3 green**, then the browser keyboard check added independent coverage.
- Boundary regressions: **2 red / 3 passing → 5 green**, catching unsupported referenced-format
  silence and a start marker at the exclusive frame endpoint.
- Final input regression: **1 red → 1 green**. An object-valued preset type with a non-callable
  `toString` previously produced a generic read error. A direct string type guard now gives the
  agreed unknown-type warning without coercion or further semantic validation.
- Focused total: **76 passed** across three test files. No existing test was edited, deleted,
  skipped or weakened. No assertion in a pre-existing file changed.
- New-test correction: removed Testing Library's unsupported `exact` option; a string role name
  remains exact. The first G-local attempt stopped at that type error, followed by a successful
  focused typecheck before the second gate. Earlier header parameter-property syntax was also
  corrected to conform to `erasableSyntaxOnly`. A control-character regex lint failure was fixed
  with equivalent character-code checks, without disabling the lint rule.
- New e2e navigation correction: used the existing `openAdvanced` helper for the inner preset
  disclosure instead of opening only the outer drum disclosure. The initial focused run was
  interrupted after inspecting the first hidden-trigger timeout; timeouts were not increased.
- Cross-profile smoke initially had 4 failures at the same new Tab assertion in WebKit/Safari.
  The production dialog now explicitly advances its persistent controls on Tab; the assertion
  stayed intact. The focused WebKit/Safari rerun passed **6/6** after rebuilding production output.
- Other node-owned corrections: byte-bound fixtures/assertions now use the independent literal
  268,435,456 instead of importing the production limit, so moving the production bound does not
  silently move the test expectation. The native cancel/abort assertions were strengthened from
  positive counts to exactly one each, proving the later deflated entry is not started. ZIP fixture
  CRC fields were filled for ordinary payloads; no existing test assertion changed.

## Initial build verification (historical)

| Check | Fresh evidence so far |
| --- | --- |
| Focused units | 76 passed, 3 files, 0 failed |
| Pre-final-commit G-local | `npm run check` exit 0: **1,822 passed, 171 files**; typecheck/lint/build/PWA pass |
| Post-commit G-local | `npm run check` on `fca42c9` exited 0: **1,823 passed, 171 files**, typecheck/lint/build/PWA all pass |
| Full production Chromium G-e2e | `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` on `fca42c9` exited 0: **417 passed, 6 existing conditional skips, 0 failed, 0 flaky**, 423 selected (2.4 min) |
| Focused Chromium | 3 passed, 0 failed, 0 flaky |
| Final all-profile smoke | On final source `fca42c9`: **15 passed**, 0 failed, 0 flaky; all five profiles |
| Initial all-profile smoke | 11 passed / 4 WebKit/Safari keyboard failures; corrected as above |
| Focused final WebKit / Mobile Safari | 6 passed, 0 failed, 0 flaky |
| macOS visual | `CI=1 npx playwright test --config=playwright.visual.config.ts --update-snapshots=none` on `fca42c9`: **12 passed**, 0 failed, baselines unchanged (46.6 s) |
| Fork Quality | Not yet pushed; no run/result claimed |
| Security reviews | Pending separate cold SPEC and STANDARDS reviews by the lead |

Local instances of all CI browser profiles supported `DecompressionStream('deflate-raw')`:
Chromium, Firefox, WebKit, Mobile Chrome and Mobile Safari. The e2e suite attaches a JSON support
record per instrument/profile; actual remote CI execution is still pending. Feature-unavailable
behavior is forced deterministically in unit tests. The existing push-workflow browser-regression
job selects an explicit file list that does not include this new smoke file; that workflow was
not changed. The new smoke runs in the push Chromium suite; the other four profiles were checked
locally (and are included by the scheduled full matrix). Native cancellation was demonstrated in jsdom
and all five local engines/profiles; the browser test asserts exactly one canceled reader/aborted
writer, a closed reader, stable compressed write count and <=64 KiB compressed writes.

A private backup and SHA-256 inventory cover the **62 pre-existing output files**. Their hashes
were verified after the initial gates. The full Chromium screenshot suite rewrote 48 files; those
were restored from the private backup and all 62 original SHA-256 hashes rechecked. Preservation
is verified again after the final suite; output files are never staged.
No baseline PNG, `.github` file, GRAPH, STATUS, dependency or lockfile was edited or staged.
No checker network code, console.log, explicit TypeScript any, secret, cache or absolute local path
was added. Detailed logs stay outside the repository. Vault Home was read; no matching project
page existed, and no out-of-worktree vault edits were made by this scoped worker.

The six unchanged default-Chromium skips are the explicit fake audio/MIDI capture case,
missing-note guided flow, three guided multisample completion variants and the real-worklet
stem recording device case. They retain their original conditional gating; this node added no
skip and changed none of their assertions. Their dedicated CI jobs remain required.

## N8 recommended device checks and remaining limits

1. Open a real device-exported drum preset and a multisample preset. Compare all warnings with
   actual OP-XY loading; real device presets were not supplied for this node.
2. Check native 48 kHz, >24 multisample regions, format-specific depths, intentional extra samples,
   and accepted filename characters. The checker is an export-policy validator, not a new claim
   about undocumented hardware rejection.
3. Use a known-bad missing-reference/range preset and confirm the reported entry path. Verify the
   chosen source files remain byte-identical and the app editor/history are untouched.
4. Check folder selection with OS symlinks on each supported OS/browser and review the stated
   browser-filesystem trust limitation; ZIP symlink records must always reject.
5. Use VoiceOver through pickers, progress, grouped results, Tab/Shift-Tab and Escape. Confirm
   focus restoration after success, error, cancellation and selecting another input.
6. Bind device acceptance to the final landing candidate SHA. Cold reviews and fork Quality
   completion remain required before this node is called accepted.

## Background: original JSZip discovery probes (attempt 1)


`node_modules/jszip/package.json` and a runtime require both identify **3.10.1**.
No package or lockfile was changed. Four generated in-memory probes ran with
`node --input-type=module` and exited 0; they characterize the dependency, not checker acceptance.
No binary fixtures were written.

| Probe | Actual result | Implication |
| --- | --- | --- |
| 2 MiB zero-filled entry, DEFLATE compressed; local and central uncompressed sizes patched to 1; call `pause()` on the first output chunk | ZIP 2,163 bytes; **2,097,152 actual output bytes, 128 callbacks**, despite pausing on every callback | Bytes can be counted independently of declarations, but `pause()` does not promptly stop the current inflation. A callback guard could discard output after a budget breach; it would not abort the inflater as required. |
| 513 empty entries; EOCD counts patched to 1 | `loadAsync()` successfully returned **513 entries** | A declared-count precheck or a limit applied after `loadAsync()` is insufficient. |
| Two central/local records renamed to `patch.json` | Public map contains one name, content **second** | Duplicate detection after JSZip loading cannot satisfy the requirement; it is last-wins. |
| UNIX-created entry mode `0120777` | `unixPermissions` **41471**; symlink type mask matched | Ordinary UNIX symlinks are detectable. Lack of symlink support is not the reason for stopping. |

Installed-source evidence:

- `lib/zipObject.js`: `internalStream('uint8array')` creates an entry stream; `async()` instead
  calls `accumulate()` and holds the whole output. `nodeStream()` is a Node API, not a browser solution.
- `lib/stream/StreamHelper.js`: public controls are `pause()`/`resume()`; no public cancel/abort.
- `lib/flate.js`, `FlateWorker.processChunk()`: one compressed input chunk is passed to pako's
  synchronous `push()`. `onData` forwards each output through `GenericWorker.push()`.
- `lib/stream/GenericWorker.js`, `push()`: emits data without testing `isPaused`.
  Thus pausing upstream cannot interrupt the inflation already executing on that stack.
- `lib/zipEntries.js`, `readCentralDir()`: creates and stores a `ZipEntry` for each consecutive
  central-directory signature, without an entry limit or caller callback. The EOCD record count
  is compared afterward and some mismatches are tolerated. `load()` does all of this before
  returning. ZIP64 handling is also outside a caller-controlled record budget.
- `lib/load.js`: reads the whole input through `prepareContent()`; constructs `ZipEntries`
  before exposing entries; inserts entries by resolved name. `checkCRC32: true` starts entry
  decompression during loading, before a checker could install its own byte-budget callback.
- `lib/zipEntry.js`, `processAttributes()`: exposes UNIX mode when the creator platform is UNIX.
  The public object has UNIX/DOS permissions, not a complete raw central-directory record.
  Raw attributes and duplicate records must be checked before this lossy loading stage.

Documentation discovery used the installed `ctx7` CLI, first resolving JSZip, then fetching
`/stuk/jszip`. Context7 indexed v3.10.2 and v3.1.5, **not v3.10.1**; current documentation is
supplementary. Installed source and executable 3.10.1 probes govern these conclusions.
The [documented pause behavior](https://stuk.github.io/jszip/documentation/api_streamhelper/pause.html)
claims subsequent data stops; the compressed-entry probe demonstrates why relying on that
claim alone is unsafe here. The [loadAsync documentation](https://github.com/stuk/jszip/blob/main/documentation/api_jszip/load_async.md)
also describes replacement by name and sanitization of relative traversal components.
Original names are available as `unsafeOriginalName` for retained non-directory entries,
but this does not recover overwritten records.

### Reproduce the four dependency probes

Run from the repository root with installed dependencies. This creates no files and retains
only counters for decompressed output.

```sh
node --input-type=module <<'JS'
import JSZip from 'jszip';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
process.stdout.write(`JSZip ${require('jszip/package.json').version}\n`);
const z = new JSZip();
z.file('bomb.bin', new Uint8Array(2 * 1024 * 1024));
const b = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
const cd = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
b.writeUInt32LE(1, cd + 24);
b.writeUInt32LE(1, 22);
const loaded = await JSZip.loadAsync(b);
let total = 0, chunks = 0;
await new Promise((resolve, reject) => {
  const s = loaded.file('bomb.bin').internalStream('uint8array');
  s.on('data', data => {
    total += data.byteLength;
    chunks++;
    s.pause();
    if (chunks === 1) setTimeout(resolve, 20);
  });
  s.on('error', reject);
  s.resume();
});
process.stdout.write(JSON.stringify({ zipBytes: b.length, total, chunks }) + '\n');
const many = new JSZip();
for (let i = 0; i < 513; i++) many.file(`f${i}`, '');
const mb = await many.generateAsync({ type: 'nodebuffer' });
const eocd = mb.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
mb.writeUInt16LE(1, eocd + 8);
mb.writeUInt16LE(1, eocd + 10);
const manyLoaded = await JSZip.loadAsync(mb);
process.stdout.write(JSON.stringify({ loadedEntries: Object.keys(manyLoaded.files).length }) + '\n');
const dup = new JSZip();
dup.file('patch.json', 'first');
dup.file('other.json', 'second');
const db = await dup.generateAsync({ type: 'nodebuffer' });
for (let p = db.indexOf('other.json'); p !== -1; p = db.indexOf('other.json', p + 10))
  db.write('patch.json', p);
const dl = await JSZip.loadAsync(db);
process.stdout.write(JSON.stringify({
  loadedNames: Object.keys(dl.files), retained: await dl.file('patch.json').async('string'),
}) + '\n');
const sym = new JSZip();
sym.file('link.wav', 'target.wav', { unixPermissions: 0o120777 });
const sl = await JSZip.loadAsync(await sym.generateAsync({ type: 'nodebuffer', platform: 'UNIX' }));
process.stdout.write(JSON.stringify({
  unixPermissions: sl.file('link.wav').unixPermissions,
  symlink: (sl.file('link.wav').unixPermissions & 0o170000) === 0o120000,
}) + '\n');
JS
```

