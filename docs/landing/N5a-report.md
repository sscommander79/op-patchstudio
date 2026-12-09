# N5 (a) — multisample root-note invariant

## WebKit legacy seed

Narrow repair from `129c287` on `harness/studio-landing`. **Root cause: the e2e seed bypassed the app's binary serialization and wrote native Blobs.** The required local WebKit reproduction produced **8 passed / 1 failed**, with the same `page.evaluate: null` at line 226. A temporary per-request diagnostic then identified the first sample put: event **`error`**, **`UnknownError: Error preparing Blob/File data to be stored in object store`**, request state **`done`**, database version **2**. The database had opened successfully; the sample request failed while `tx.error` was still null, so the old transaction error handler rejected with null. This was not a blocked-open/versionchange failure.

`src/utils/indexedDB.ts` already avoids this WebKit failure by storing Blob bytes as `{ __opPatchBinary: 1, bytes: ArrayBuffer, mime }` and restoring the Blob on reads. The seed now uses that same envelope. The legacy session, metadata, PCM bytes and all assertions remain unchanged; no app fix was needed. Open/error/blocked/unexpected-upgrade and transaction error/abort handlers reject real contextual `Error`s with the event type and available error name, and close acquired connections. Transaction errors use the failed request's error before falling back to `tx.error`. Temporary diagnostics were removed.

**Red → green:** the unchanged legacy journey fails on the original native-Blob seed, then passes **1/1** on WebKit with the binary envelope. The required matrix also passes it on WebKit, Mobile Safari, Chromium and Firefox, retaining exact `[0.75, 0.25]` audition evidence, conflict flags, blocked export and resolution by exclusion. A byte comparison proves all setup outside the seed and every downstream assertion are unchanged.

| Gate | Result |
|---|---|
| `npm run check` | PASS: typecheck, lint, **135 files / 1,484 tests**, fresh production build and PWA verifier. |
| `npm run format:check` | PASS. |
| Required production four-project run, two named specs, `--workers=1` | **99 passed, 0 failed, 0 flaky, 1 existing skip**, 2.5 min, retries 0. Chromium **25/25**, Firefox **24 passed / 1 skipped**, WebKit **25/25**, Mobile Safari **25/25**. `uptime` immediately before invocation: **25.11 26.63 26.03**. |
| `CI=1 npm run test:visual` | **12 passed, 0 failed**, 38.5 s; all **12 baseline hashes unchanged**. |

The existing Firefox skip remains the synchronous audio-clock injection case; no skip, assertion, timeout or baseline was changed. Commands:

```sh
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/multisample-table-audit.spec.ts --project=webkit --workers=1
# After diagnosis, the focused legacy case passed; then all required gates ran:
npm run check
npm run format:check
uptime
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/multisample-table-audit.spec.ts tests/e2e/file-entry-audit.spec.ts --project=webkit --project="Mobile Safari" --project=chromium --project=firefox --workers=1
CI=1 npm run test:visual
```

Every Playwright invocation (original red, diagnostic red, focused green, matrix and visual) first backed up and SHA256-verified all **62** original `output/playwright/` files, then restored and hash-verified the full tree. Final independent verification matched the current tree to **all five** backups. Receipts, backup directories and browser log paths: `/tmp/n5a-webkit-output-verification.json`. Assertion/baseline proof: `/tmp/n5a-webkit-source-verification.json` and `/tmp/n5a-webkit-baselines.json`. Check/format logs: `/tmp/n5a-webkit-check.log`, `/tmp/n5a-webkit-format.log`. The diagnostic log in the receipts index preserves the exact request error quoted above.

Only the e2e spec and this report changed. STATUS/GRAPH, `.github/`, snapshots and app code are untouched; the pre-existing untracked output folder is preserved. No push or other model CLI was used. Implementation and local gates are ready for lead review; cold review, integration and vault updates remain lead-owned.

## Drum unassigned regression

Narrow repair starts at `ca25dc5` on `harness/studio-landing`. Correct pre-N5a comparison baseline: **`2c818ae`**. `94b89a8` already includes `cd90824`; comparing against it could not establish that the drum destination handler predated N5a. The earlier attribution below is corrected accordingly.

Red evidence on the current source: fresh `npm run build` passed. Production Chromium ran the two existing `file-entry-audit.spec.ts` tests unchanged (`--grep 'drum import rejects malformed|export preflight edits name'`): **2 failed, 0 passed**, both at `applyAudioImport` waiting for the review to close. Load before the run: **12.35**. Log: `/tmp/n5a-drum-browser-red.log`.

New component/unit regression evidence before the fix: **4 failed / 25 passed** across `AudioImportProvider.test.tsx` and `recordingApplication.test.ts`. Failures prove destination changes untick an included drum row, re-tick an explicitly excluded drum row, untick a pending multisample collision, and change the drum root-validation message. Log: `/tmp/n5a-drum-unit-red.log`. No existing test assertion or e2e file changed.

The browser run copied and SHA256-verified all **62** original `output/playwright/` files before execution, then restored and hash-verified the whole tree. Receipt and original tree: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5a-drum-pw-4mji4ca2/`.

Failing-test commit: `8670189`. Focused green after the fix: **29/29**, `/tmp/n5a-drum-unit-green2.log`. The first green attempt reached a later, newly written assertion that assumed insertion order (`60,64`, `old-60.wav,b.wav`); the existing app sorts roots descending. It was corrected to exact `64,60`, `b.wav,old-60.wav`, and final `64,60,59`, `b.wav,old-60.wav,a.wav`. Root values, original-file preservation, pending checkbox state, partial receipt, and eventual addition assertions all remain. No pre-existing assertion changed.

The drum destination handler is now byte-for-byte identical to `2c818ae`: it updates destination and replacement consent, never Include. A checked unassigned drum row reaches `drum-unassigned`; an unchecked row stays out regardless of later destination changes. The multisample destination is separately an **explicit pending-assignment state**: its existing `unassigned` / "Don't add yet" guard skips that row in selections and disables Add when no assigned rows remain. It no longer needs to untick Include. A pending included collision survives a partial Apply; the new test checks its original occupant and both files, then explicitly chooses Nearest and proves all three files land at exactly `64,60,59`. Existing replace/nearest/cancel and stale-identity tests also pass. No new reassignment fallback or discard path was introduced.

### Drum-hunk audit against pre-N5a `2c818ae`

Compared each of the four assigned files using `git diff 2c818ae HEAD -- <file>` at the red commit, then `git diff 2c818ae -- <file>` including the fix. Coordinates below are the original baseline hunk starts. Every N5a hunk is listed, including those with no drum effect.

| File / baseline hunk(s) | Drum effect and disposition |
|---|---|
| `AudioImportProvider.tsx` 1, 30 | Pure multisample helper imports and optional occupant-identity type. No drum execution/state change; retained. |
| `AudioImportProvider.tsx` 272 | Invalid-note reason only after the drum row-creation return. Multisample-only; retained. |
| `AudioImportProvider.tsx` 434 | Occupant identities only for multisample replacement selections. No drum effect; retained. |
| `AudioImportProvider.tsx` 444 | Shared validator replaces duplicate-root set inside `instrument === 'multisample'`. No drum effect; retained. |
| `AudioImportProvider.tsx` 481 | `confirmNote` validation, included-zone occupancy and collision reason. Called only by multisample NoteSuggestion. No drum effect; retained. |
| `AudioImportProvider.tsx` **703** | **Drum regression:** destination handler set `include` on any pad/unassigned choice. Removed the assignment and restored the complete pre-N5a handler byte-for-byte. Only the explicit drum Include checkbox changes inclusion. |
| `AudioImportProvider.tsx` 724 | All changes are inside the multisample side of the instrument conditional: same-import collision selector, explicit nearest/replace, all-occupant identity/count, included-root policy. Retained. Removed the matching `include: destination !== 'unassigned'` assignment here too; pending is controlled by destination, not by unchecking the row. |
| `audioImport.ts` 1, 31 | Pure helpers and optional identity field on `multisample-root` destination only. No drum effect; retained. |
| `audioImport.ts` 371 | Root validation, included occupants, all-occupant replacement and capacity, entirely inside the non-drum branch. Drum finalize branch is byte-identical. Retained. |
| `recordingApplication.ts` 1, 24 | Pure helpers and optional identity field on multisample target only. No drum effect; retained. |
| `recordingApplication.ts` **139** | **Shared drum-visible change:** invalid-root error wording changed for all recordings. Restored exact pre-N5a drum wording `Root notes must be whole MIDI values from 0 to 127`; preserved the N5a multisample wording by passing instrument into this validator. Validation conditions and limits are unchanged. Added a drum-specific exact-message regression. |
| `recordingApplication.ts` 162 | Preparation occupancy/identity/duplicate validation under `instrument === 'multisample'`. No drum effect; retained. |
| `recordingApplication.ts` 202 | Capacity excludes all replaced included root occupants only under multisample instrument/target/replace guards. Drum estimates, capacity and encoding unchanged; retained. |
| `recordingApplication.ts` 299, 316 | All-occupant replacement, root checks and capacity occur after the drum return. Complete drum finalize branch is byte-identical; retained. |
| `useFileUpload.ts` 1 | New hook reads context only; its no-provider fallback does not throw until a multisample mutation is requested. No drum execution change; retained. |
| `useFileUpload.ts` 42, 64 | Multisample callback and dependencies use the root-choice provider. Drum upload and clear callbacks are byte-identical; retained. |

No other drum-affecting hunk was found. No change was needed in `audioImport.ts` or `useFileUpload.ts`. Local diff evidence: `/tmp/n5a-drum-audit-before.diff`, `/tmp/n5a-drum-audit-after.diff`; byte-comparison receipt: `/tmp/n5a-drum-byte-audit.json`.

### Regression gates

| Gate | Result |
|---|---|
| Fresh `npm run build`, then `npm run check` | PASS: typecheck, lint, **135 files / 1,484 tests**, production build and PWA verifier; no unhandled errors. |
| `npm run format:check` | PASS. |
| Required production Chromium + Firefox, two named specs, `--workers=1` | **49 passed, 0 failed, 0 flaky, 1 existing skip**, 1.2 min, retries 0. Chromium **25/25**; Firefox **24 passed / 1 skipped**. Both original drum failures pass unchanged in both browsers. Load **17.73**. |
| Full production Chromium, `--workers=1` | **286 passed, 0 failed, 0 flaky, 6 existing skips**, 8.5 min, retries 0. Load **18.17** at invocation. |
| `CI=1 npm run test:visual` | **12 passed, 0 failed**, 38.2 s; all **12 baseline image hashes unchanged**. Load **29.77** before invocation. |

The existing Firefox skip is the synchronous audio-clock-advance injection case (`multisample-table-audit.spec.ts:85`); its unchanged condition documents Firefox's task-stable clock. Ordinary keyboard audition still runs. No skip was added in this pass.

Logs: `/tmp/n5a-drum-build.log`, `/tmp/n5a-drum-check.log`, `/tmp/n5a-drum-format.log`, `/tmp/n5a-drum-browser-green.log`, `/tmp/n5a-drum-chromium-full.log`. Required browser output backup/restore: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5a-drum-pw-3e4u7srh/`, **62/62 file hashes verified**. All nine byte-comparison regions in `/tmp/n5a-drum-byte-audit.json` match pre-N5a source exactly, including shared capacity-estimate/encoding code.

Output custody for **every** Playwright run (red, required green matrix, full Chromium, visual): each invocation first copied and SHA256-verified all **62** original files; each restored the complete tree and checked every relative-path hash. Final independent verification matches the current tree to **all four** manifests: `/tmp/n5a-drum-output-verification.json`. Full Chromium backup: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5a-drum-pw-2otlbzod/`; visual backup: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5a-drum-pw-da36v_m8/`. Visual log: `/tmp/n5a-drum-visual.log`; baseline hash manifest: `/tmp/n5a-drum-visual-baseline-hashes.json`.

Commands (after a fresh production build, each browser invocation preceded by `uptime` and wrapped with the verified output backup/restore):

```sh
npm run check
npm run format:check
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/file-entry-audit.spec.ts tests/e2e/multisample-table-audit.spec.ts --project=chromium --project=firefox --workers=1
PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium --workers=1
CI=1 npm run test:visual
```

`git diff --check ca25dc5` passes. Both named e2e files and their shared import helper are byte-unchanged from `ca25dc5`; no assertion, timeout, skip or snapshot changed. The only adjusted test expectations are the **newly introduced** multisample ordering assertions documented above; all assertions predating this pass remain unchanged. No check failed twice after a root-cause fix. No push, forbidden-file edit, other model CLI, output commit or additional delegation occurred. The only untracked path remains the pre-existing `output/playwright/opxy-light-20260930/`.

Implementation and local verification are ready for lead review; no N5a acceptance or cold review is claimed. Integration, cold reviews, STATUS/GRAPH and vault updates remain lead-owned.


## Round-1 fixes

Round-1 base: `94b89a8`, assigned `harness/studio-landing` worktree. This section supersedes the original implementation claims below. The lead's settled decisions in the repair brief govern the read-time enforcement and audition policy. No push, integration, acceptance or cold re-review is claimed by this worker. STATUS/GRAPH, `.github/`, snapshots and committed `output/` remain untouched.

### Dispositions (all 18 findings)

| # | Disposition and evidence |
|---|---|
| 1 | Fixed. `exportableMultisampleZones` defines included + file + buffer, retaining original indices. `multisampleExportRanges` first checks uniqueness across **all** included zones, then computes ranges over that exportable set. The generator and preflight share that selection. Actual generated ZIP tests cover an audio-less top and middle root: contiguous `[0,48]`, `[49,127]`, with the correct surviving keycenters. |
| 2 | Fixed. All six discarded validator calls removed, including the per-dispatch wrapper. The three spy assertions are replaced by named conflict, blocked-export and cleared-after-resolution assertions on their original load paths; all earlier preservation/round-trip assertions remain. `MultisampleLoadRoutes.test.tsx` separately drives the real session hook/IndexedDB restore, LibraryPage Load/real library API and ProjectToolbar Open project/real archive parser. Each derives a non-destructive warning naming C3/MIDI 60 and both files, keeps both zones, blocks export, and clears the derived conflict/export block after exclusion. Enforcement points are documented at the top of `multisampleZones.ts`. Undo/redo additionally asserts blocked/cleared export. |
| 3 | Fixed. AppContextProvider mounts exactly one `MultisampleRootChoiceProvider`; callers submit intent and render no dialog. Requests reserve FIFO position **before** decode, including out-of-order decode completion. Current state is read when a request reaches the front, on every state update, and when deciding. A now-free key commits without asking; a newly occupied key asks. The requested row object takes precedence over shared file/buffer identity; an ambiguous fallback is rejected with an error. Tests cover hook-only consumers, both decode races, two resolved drops, out-of-order decodes, state changed during the dialog, and shared-audio rows. |
| 4 | Fixed. Export conflicts still block export. `multisampleAuditionRanges` uses the shared range calculation with one representative per included valid root, so duplicate roots do not empty the keyboard map. The first included occupant supplies playback. Production Chromium restores a duplicate pair plus a valid zone, plays both the valid root and conflicting root, checks actual source-buffer samples `[0.75, 0.25]`, verifies the conflict marker and no unassigned-key flow, then checks export remains blocked. |
| 5 | Verified existing behavior and added coverage. The real `savePresetToLibrary` → fake IndexedDB → deserialize/library-load test retains `included: false` and distinct decoded PCM. Generated ZIP contains only `legacy-a.wav`; the excluded file is absent. No serialization fix was necessary because the stored metadata spread already carries inclusion. |
| 6 | Fixed. Dialog, focus/table flags, preflight/generator, import review and recording distinguish invalid roots from duplicate roots. Tests cover null, NaN, non-integer, -1 and 128, the invalid-root edit path and absent Replace action. Replace cannot commit an invalid root. `assignMultisampleZone` retains the original array when nearest cannot resolve; reducer paths report an error instead of throwing. Recording root 128 explicitly says "Invalid root note". |
| 7 | Fixed. LOAD synchronizes `note` only for the assigned/moved zone; a test retains an unrelated zone's source annotation. |
| 8 | Fixed. Nearest is disabled for new loads at 24 zones, including the import-review option. Untargeted capacity copy says to remove a zone; a free-root Replace cannot add zone 25. Tests check capacity, allowed occupied-root replacement, and rejected free-root replacement. |
| 9 | Fixed. Conflict markers have `role="img"` and an accessible name. Role-less descriptions removed from keyboard divs. Unit/e2e marker queries now require image role plus the original exact name; all visibility/count expectations remain. The playable key itself also names the conflict, so it is conveyed independently of a button descendant icon. |
| 10 | Fixed. Import and recording review carry an array of every expected occupant. Preparation/commit checks each file/buffer identity and count; changing only the second legacy occupant rejects replacement. The choice dialog and import review say "Replace 2 recordings at this note" for a pair. Tests verify the dialog count, replacement of both occupants, and import/recording rejection when occupant two changed. |
| 11 | Fixed. Reducer selection follows the assigned zone after load/move/replace and clamps on removal. Tests check assigned-zone focus, replace focus and removal. The existing tool reconciler continues to follow retained audio identity. |
| 12 | Fixed. Descending `[72,60,48]` source-index mapping is asserted. Frozen session/library/archive fixtures now contain distinct 0.25 / -0.5 PCM, preserved and compared by zone on each round trip. Capacity fixtures have distinct signatures (24/24 asserted, including transposed digits). Keyboard banners receive the note-label function. Dead `60 + originalIndex` export fallbacks removed. |
| 13 | Fixed. E2e waits for Workspace navigation and completion of the app's saved-work check before seeding; IndexedDB is opened without a hard-coded version. |
| 14 | Covered. The named production replacement route is `Choose replacement multisample` → focus `onReplace(selectedIndex,file)` → `MultisampleTool.handleFileUpload` → `AudioImportProvider.beginFiles` with the current root → note confirmation → collision Assignment choice → reviewed import/reducer commit. Production UI test drives that input, checks Replace/Nearest and disabled Add before a decision, cancels and proves the original remains. |
| 15 | Covered. Production UI test edits the table's explicitly identified MIDI-72 row onto MIDI 60, verifies the dialog and Cancel restoring C4; it then excludes that zone, moves its excluded root to 60, re-ticks Include, verifies the dialog, and cancels with exclusion preserved. |
| 16 | Audited; no root/inclusion writer found. All production `UPDATE_ALL_MULTI_SAMPLES` callers are table `handleSaveForAll` and focus `onSaveForAll`, fed by `WaveformZoomModal.payload(true)`. That function constructs only in/out/loop bounds and crossfade metadata; it cannot include `rootNote` or `included`. No choice-flow bypass added. |
| 17 | Documented intentional N4 behavior change. Previously a root below 0 could export under invented `60 + index`; every invalid included root now blocks device export with distinct "Invalid root note" wording and an edit-root path. No root is silently invented or rewritten during load. |
| 18 | Forward-compatibility limit documented: older builds ignore `included: false`, so opening the same saved project in an older build may audition/export zones excluded here. Current session/library/archive storage retains the flag; this is not a format that can force old code to honor it. |

### Test-first commit groups and observed red → green

| Group / findings | Failing-test commit and observed red | Fix commit and observed green |
|---|---|---|
| Exportable coverage, audition/index mapping (1,4,12) | `94ca4ad`: **3 failed / 17 passed** | `f362e0b`: **20/20** |
| Load notice and stronger spy replacements (2,5) | `e541915`: **3 failed / 4 passed** | `ed4f1e3`: focused persistence/storage/mutation **18/18** |
| App-wide FIFO / decode races (3) | `2ebe8fd`: **5 failed** | `732f0b7`: queue and focus suites **19/19** |
| Invalid roots, identity, capacity, note/selection (6–11) | `d88c239`: **18 failed / 30 passed** | `34b7220`: expanded mutation/intake/import/recording suites **85/85** |
| Exact row for shared file/buffer identity (3) | `50aa75b`: **1 failed / 8 passed** | `111a538`: **9/9** |
| Distinct capacity fixture PCM (12) | `879092d`: **1 failed / 31 passed** (20 unique signatures, expected 24) | `9df53cb`: **32/32** |
| Table Enter/blur single choice (3,15) | `de68427` added the test; `dcf56e0` fixes test import/mock initialization and reproduces the actual bug: **1 failed / 28 passed** | `9118d2e`: **29/29**; browser follow-up exposed the native Enter default below |
| Enter native activation prevention (15) | `e8ef0a5`: **1 failed / 8 passed**; Chromium at `9118d2e` had **1 failed / 8 passed** because the choice closed during the initiating Enter | `b3ff224`: **9/9** unit; browser gate below covers the final source |
| Playable key accessible conflict name (4,9) | `e6f2e1d`: **1 failed / 12 passed** | `7a653db`: **13/13** |

Supplemental route/coverage commit `87a9ba6` strengthens paths already green after the earlier fixes. The exclusion/library storage behavior was already correct when its new test was introduced; no independent red is claimed for that behavior. `78fadb1` corrected the newly regenerated archive fixture to the existing v1 STORE encoding and made the no-provider error fallback consume a rejected decode promise. The initial fixture check failed because I had encoded it using DEFLATE; no parser rule was relaxed. The original full-unit audit passed 1,463 tests but reported one unhandled decode rejection from the isolated no-provider hook fixture. The fixture now mounts the real provider and the fallback consumes its promise; final check has no unhandled errors. Local group logs: `/tmp/n5a-r1-g{1,2,3,4,6,7,8,9,10}-{red,green}.log (the actual table reproduction is `g8-red-real.log`; initial `g8-red.log` exposed the mock import-order setup error)`; route logs `/tmp/n5a-r1-routes.log`, `/tmp/n5a-r1-supplement-green.log`.

### Assertion changes — old and new side by side

No existing explicit behavior assertion was removed. The three discarded-call spies were replaced as explicitly authorized. The newly authored re-inclusion driver action also needed correction: its implicit checked-state assumption conflicted with the required pending-choice behavior, documented below for reviewer approval. Other exact action/locator corrections are also shown. Provider wrappers and full expected-occupant fixture setup changed without deleting their existing assertions.

| Path | Old | New / stronger behavior |
|---|---|---|
| Session deserialize test | `expect(spy).toHaveBeenCalledWith(project.multisampleFiles)` | Named duplicate-root report includes MIDI 60 and both files; preflight blocks; excluding zone 1 yields no conflicts and no preflight errors. The original unchanged-byte, root preservation and save/reload assertions remain. Real session-hook notice route is separately covered. |
| Library deserialize test | Same discarded-call spy | Same named conflict, blocked export and cleared-after-exclusion assertions, on the deserialized library project; original byte and round-trip assertions remain. Real LibraryPage Load is separately covered. |
| Archive import test | Same discarded-call spy | Same named conflict, blocked export and cleared-after-exclusion assertions, on the actual imported archive; exact archive-byte and re-export/re-import assertions remain. Real ProjectToolbar Open project is separately covered. |
| Unit focus flag | `getByLabelText('Root-note conflict for legacy-a.wav')` with `toBeVisible()` | `getByRole('img', {name: 'Root-note conflict for legacy-a.wav'})` with the same `toBeVisible()`. |
| E2e focus/table/keyboard flags and cleared flag | `getByLabel(originalName, {exact:true})` with original visibility or count-0 expectation | `getByRole('img', {name:originalName, exact:true})` with the **same** expectations. Names: `Root-note conflict for legacy-a.wav`, `Root-note conflict for legacy-b.wav`, `Root-note conflict at MIDI 60`. |
| New table collision test, first browser failure | `.getByPlaceholder('C4 or 60').first()` expected C4 | Same C4 and Cancel-reverts-to-C4 assertions; locator now identifies `[data-audio-import="multisample"][data-multisample-root="72"]` before editing. The table displays reverse storage order, so the old locator chose C3. No timeout or expectation weakened. |
| New re-inclusion test, second browser failure | `include.check()` implicitly required checked immediately, before consent | `include.click()` requests inclusion; explicit `not.toBeChecked()` assertions now verify pending state while the dialog is visible **and** after Cancel. The pre-existing explicit assertions remain. This new test had not previously passed; the corrected driver action matches the specified choice flow. |
| Audition test, Firefox/WebKit startup | Two rapid pointer clicks followed by exact `[0.75,0.25]` source-buffer assertion | Hold each key with Enter until its source starts, then release; retain the original exact two-source assertion, add the first-source assertion, and still click both mapped keys explicitly before the unchanged unassigned-flow assertion. This avoids testing pointer-up cancellation during initial AudioContext startup as the root-map invariant. Product audio startup logic was not changed. |
| New conflict-key button locator | Exact `MIDI note 60, loaded` | Exact `MIDI note 60, loaded; Root-note conflict`, matching the strengthened key name. The marker name and exact PCM assertions remain. |

### Updated path inventory

- `multisampleZones.ts`: pure validity/conflict reasons and shared range algorithm; exportable-set selection; export ranges; audition-only representative ranges; explicit assign/nearest/cancel policy; complete reviewed-occupant identity check; conflict wording/labels. Inclusion defaults to true for old data.
- Explicit fallback uploads: `useFileUpload.handleMultisampleUpload` reserves an app-level queue position with its decode promise. The single provider resolves current occupancy, capacity and target identity. Cancel dispatches no mutation. Request completion drives the upload loading lifecycle.
- Table root blur/Enter, focus Change assignment and focus re-inclusion submit to the same provider. Table Enter prevents its native default and commits through blur once, preventing duplicate queue entries and unintended activation of Cancel. File replacement uses the production route named in item 14. Keyboard-target drop uses AudioImportProvider in the app, or the same FIFO fallback without it.
- `LOAD_MULTISAMPLE_FILE` and `UPDATE_MULTISAMPLE_FILE` apply explicit resolutions through `assignMultisampleZone`; invalid resolutions/no-free/capacity errors retain source zones. Unresolved legacy/raw duplicates remain visible. Load touches only its assigned note annotation. Selection follows the assigned zone; removal clamps.
- Reviewed import: AudioImportProvider distinguishes invalid/duplicate review copy, snapshots every occupying identity when Replace is chosen, and passes it through prepared import to `finalizeAudioImport`. No discarded final validation. Identity/capacity errors retain the project/review through existing receipts.
- Recording: tool captures every target occupant; recording review displays the replacement count; prepare and finalize both check complete identity sets. Draft/final roots reject invalid values with invalid-root wording. No discarded final validation.
- Undo/redo: projectHistory restores snapshots unchanged; table/focus/keyboard and export re-derive conflicts from the restored state. Tests prove export blocked after undo and cleared after redo.
- Session restore: `useSessionManagement.loadSession` → actual IndexedDB manager → `deserializeProject` → RESTORE_SESSION. Archive import: ProjectToolbar Open project → actual archive parser → `deserializeProject` → IMPORT_PROJECT. Library Load: LibraryPage → real IndexedDB record → `deserializeLibraryPreset` → RESTORE_LIBRARY. Reducer load actions derive an existing-system notification; deserializers do not rewrite roots or run discarded validation. Library load forwards the warning for multisamples while preserving the other instrument.
- UI reads: table and focus derive reason-specific markers; keyboard banner derives shared messages with note labels. Keyboard playback uses audition ranges and the first included root occupant; these ranges are never used for export.
- Export reads: preflight names every included-root conflict and selects sources through `exportableMultisampleZones`; generator independently blocks the same conflicts and uses `multisampleExportRanges` on that same exportable set. Library single and batch paths retain their existing preflight/generator route. Backups remain permitted so unresolved work can be preserved.
- Bulk `UPDATE_ALL_MULTI_SAMPLES`: only waveform Save for all bounds/crossfade payloads, audited above. Other preserved mutation paths (reorder, clear, zero crossings, loop edits, seed/slice/prepared commits, imported preset application and MIDI-label remap) feed the same read-time flags/export gates. The unused legacy localStorage writer remains unused and unchanged.

### Final gates

Final source/test head: `7a653db` (report-only closeout follows). Final source is frozen. N5a is **NOT claimed accepted**: cold re-review/CI remain lead-owned, and the broader runs below exposed drum import failures outside this repair brief.

| Gate | Result |
|---|---|
| Fresh build | PASS (`/tmp/n5a-r1-build-final3.log`), TypeScript + Vite + PWA verifier. |
| `npm run check` after fresh build | PASS: **135 unit files, 1,480 tests**, typecheck, lint, production build, PWA verification; `/tmp/n5a-r1-check-final3.log`. |
| `npm run format:check` | PASS, `/tmp/n5a-r1-format-final3.log`. |
| Final touched production Chromium | **9 passed, 0 failed, 0 flaky**, retries 0, **8.1 s**; `npm run test:e2e:production -- tests/e2e/multisample-table-audit.spec.ts --project=chromium --workers=2`; `/tmp/n5a-r1-chromium-final3.log`. |
| Final visual | **12 passed, 0 failed**, **40.2 s**; `CI=1 npm run test:visual`; `/tmp/n5a-r1-visual.log`. No snapshot changes. |
| Final full Chromium / four-profile matrix | Not repeated on `7a653db` under the explicit high-load exception: one-minute load **37.64** before final Chromium, **28.09** before visual. Earlier broader failed evidence is retained below. CI is authoritative. |
| Scope / integrity | `git diff --check 94b89a8` PASS. Only needed source/tests/fixtures and this report changed. No push, STATUS/GRAPH, `.github/`, snapshots, N5(c), N6 or N7 work, other model CLI, or committed output. |

#### Broader failures and stop/owner disposition

The earlier full run was undertaken when load dropped to **18.39** (after an initial high-load touched run at **25.47**). Full production Chromium at `9df53cb`: **283 passed, 3 failed, 6 skipped, 0 flaky**, 4.4 min, retries 0. Two failures are `file-entry-audit.spec.ts`:

- line 90: `drum import rejects malformed OP-1 files, auditions unassigned audio, and opens setup help`;
- line 176: `export preflight edits name and includes unassigned sound only when requested`.

Both stop in `applyAudioImport` because the review stays open with **"1 added; 1 not added"**. The earlier comparison used `94b89a8`, which already contains N5a commit `cd90824`, so it did not establish pre-N5a behavior. The correct comparison against `2c818ae` identifies `cd90824` as introducing the regression: selecting `unassigned` sets `include: destination !== 'unassigned'` (false), while Apply filters to included rows. Thus the selected unassigned sound is omitted and downstream assertions do not run; they are **unverified**, not presumed green. No baseline checkout/browser run was performed, so the attribution is a source comparison, not a measured before/after baseline. Fixing this drum behavior is outside the multisample repair brief; it is left to the lead for a separately authorized repair. No assertion or timeout was weakened to hide it.

The third full-run failure was this worker's new `check()` driver action, corrected in `19d4647` with the explicit pending/Cancel assertions documented above. The touched suite then passed **9/9**. The actual CI functional list (**22 specs**) was run on Firefox/WebKit/Mobile Chrome/Mobile Safari starting at load **12.89**, retries 0. It was **interrupted deliberately** after discovering the Enter/blur duplication and first-gesture audition-driver issue, so those failures could be corrected before further broad verification. Preserved totals: **167 passed, 7 failed, 2 interrupted, 1 skipped, 203 did not run**. Firefox: **90 passed / 4 failed / 1 skipped**. WebKit: **77 passed / 3 failed / 2 interrupted**. Mobile Chrome/Mobile Safari: not reached. The seven failures comprise the two drum cases on each reached profile, plus the new legacy-audition test on both and the new table-edit test on Firefox. `/tmp/n5a-r1-matrix.log` retains the evidence; it is not a completed gate.

`dcf56e0` → `9118d2e` fixes the duplicate Enter/blur submission; Chromium then exposed default Enter activation of the freshly focused Cancel button (**8 passed / 1 failed**, `/tmp/n5a-r1-chromium-final2.log`). `e8ef0a5` → `b3ff224` supplies the missing preventDefault/propagation fix, with no assertion or timeout removal. The final **9/9** Chromium result covers both event fixes and all retained assertions. The Firefox/WebKit audition driver now holds each note until source startup before release, retaining exact PCM assertions and explicit mapped-key pointer clicks. Product startup behavior was not changed. Final Firefox/WebKit verification remains **unverified locally** under the final high-load allowance; do not infer it from Chromium or unit results.

Earlier attempts remain in `/tmp/n5a-r1-chromium.log` (8 passed / 1 wrong-row locator failure), `/tmp/n5a-r1-chromium-final.log` (full run), `/tmp/n5a-r1-chromium-touched-final.log` (9/9 after driver correction), `/tmp/n5a-r1-matrix.log` (interrupted), and `/tmp/n5a-r1-chromium-final2.log` (8/1 before Enter prevention). No run was retried without a concrete test/implementation correction. No repeated failure after the final Enter fix occurred. The separate drum failures remain unresolved; no quality acceptance is claimed.

#### Output custody

Before **each of seven** Playwright invocations, all **62** original `output/playwright/` files were copied, SHA256-verified, and restored with exact relative-path/hash verification afterwards, including the interrupted matrix. A final independent hash comparison matched the current tree to **all seven** backup manifests. Receipt: `/tmp/n5a-r1-output-verification.json`. Backups (all under the local temporary directory):

- `n5a-r1-chromium-by2df15f`;
- `n5a-r1-chromium-full-vo6pdi7c`;
- `n5a-r1-chromium-touched-final-ho7jorol`;
- `n5a-r1-matrix-n8n_uhn4`;
- `n5a-r1-chromium-final2-elbop3um`;
- `n5a-r1-chromium-final3-llfdgjd3`;
- `n5a-r1-visual-povn1ubf`.

The gate logs identify the complete absolute backup paths. The working tree retains only the pre-existing untracked `output/playwright/opxy-light-20260930/` after the report commit. These are local ephemeral receipts, not committed output.


The original first-pass report below is retained as history. Its per-dispatch validation, all-or-nothing keyboard map and caller-rendered dialog inventory are superseded by this Round-1 section. Cold SPEC/STANDARDS re-review, integration, vault milestone update, push and CI remain lead-owned.

---

Implementation base: `2c818ae`, `harness/studio-landing`. Integration and cold SPEC/STANDARDS review remain lead-owned. No push authorised or performed. No N5(c), N6 or N7 bars.

## Decisions and scope

One pure module, `src/utils/multisampleZones.ts`, reports original zone indices/names and reasons, generates export ranges, and resolves explicit choices. `included` defaults to true for legacy data. Exclusion preserves audio and is distinct from `isLoaded`. Conflict status is always derived, never persisted. No load rewrites roots.

Decision 4: extend the existing per-file import review. Detected/explicit roots require confirmation; collisions remain in review until the user explicitly replaces existing project recordings, chooses nearest (both directions, lower on ties), chooses another key, or cancels. Same-import siblings can be individually included/excluded and reassigned; their collision copy still distinguishes them from existing project audio. A stale choose-free destination is retained visibly in review via the existing import receipt, never silently discarded. The reducer's legacy/unresolved actions retain duplicate zones in the project, flag them and block device export.

Ranges preserve existing export policy: the lowest root covers 0 through that root; subsequent zones start one key above the previous root; the highest extends to 127. Invalid/conflicting data yields no ranges, never an invented playable map. The keyboard uses this shared function; no zone-map bars added.

## Red → green evidence

Logs retained locally under `/tmp/n5a-*.log`; commit pairs below are durable evidence and reproduce the failures.

| Item | Red commit / result | Green commit / result |
|---|---|---|
| Validator/ranges | `8a775a5`: suite fails to resolve missing module | `0a4b971`: 13/13 |
| Import, explicit drop choices, root edit/file replacement, history | `73c93e6`: 8 failed / 1 passed | `a0edc2c`: combined 22/22 |
| Editor, preflight, library single and batch export | `827fcd9`: 4 failed | `32bebc1`: 4/4 |
| Session/library/archive load, byte preservation, save/reload, exclusion | `ef66c78`: 3 failed / 1 passed | `67ef34c`: 4/4 |
| Visible focus flag, blocked export, edit choices/cancel/nearest | `b52deda`: 2 failed | `5ee3caf`: focused and existing components 15/15 |
| Import review nearest/replace/cancel | `c54e57a`: 3 failed / existing 13 passed | `cd90824`: 18/18 including focus conflict suite |
| Reviewed import/recording and excluded roots | `5cd4c2a`: 3 failed | `f4bea62`: 15/15 with existing intake suite |
| Replacement at capacity, nearest reinclusion note identity | `83e6ce7`: 2 failed / 9 passed | `922db38`: 11/11 |
| Fallback explicit-drop upload choices | `7b2b7a1`: 1 failed / 2 passed | `4f9624f`: 14/14 with existing focus suite |

Test-first limit: the archive preservation/round-trip test was already green when introduced, because its deserializer shared the session boundary and the export gate had already landed. Its explicit validator-call assertion and the frozen fixtures/real IndexedDB integration were added afterwards (`264c829`, `8a54596`). There is no independently observed red for that archive assertion. No red evidence has been fabricated. The validator and session/library boundary failures above preceded their fixes; the final archive test proves the shared call and preservation behaviour.

The new UI test needed to reopen Change assignment after cancel (the editor intentionally closes that control). The assertion was retained; the missing user action was added. No existing assertion was deleted or weakened. Existing assertions are unchanged; additions strengthen coverage. Table wrapper indentation was narrowed back to the original structure.

## Legacy fixtures

Frozen synthetic fixtures in `tests/fixtures/n5a/`: session v1 JSON with both audio blobs, library JSON with both audio blobs, and portable archive base64. These use the pre-inclusion schema: two included-by-default zones rooted at MIDI 60, no stored conflict status. They are generated fixtures, not owner-supplied/device data. Persistence tests check input metadata and audio bytes unchanged, both roots retained, device export blocked, and save/reload still conflicted. Excluded audio also survives session/archive round trips. Playwright restores the frozen session through IndexedDB, checks focus/table/keyboard flags, and resolves it in the UI. `multisampleInvariantStorage.test.ts` additionally uses the actual session manager and library save APIs against fake IndexedDB; it verifies stored records and every audio blob unchanged after read, then saves and reloads both zones with export still blocked.

## Path inventory

- `appReducer` wraps every action through `validateMultisampleZones`, reporting only. Includes `LOAD_MULTISAMPLE_FILE` (detected import / explicit root override), `UPDATE_MULTISAMPLE_FILE` (root edit/file replacement/inclusion/markers), clear, reorder, batch update, imported crossfade association, zero-crossing marker actions, demo seed, slice commit, prepared import/recording commit, imported preset application, MIDI note-name remapping, `RESTORE_SESSION`, `RESTORE_LIBRARY` and `IMPORT_PROJECT`. Conflicts do not rewrite or discard loaded state.
- `assignMultisampleZone` implements explicit replace/nearest/cancel for load/update. Replace removes included occupants only. Cancel returns the original state and creates no history.
- `finalizeAudioImport`: shared occupancy policy and final validation; reviewed replacements retain identity checks. Collision/capacity rejections remain in review with receipts.
- `prepareRecordingApplication` / `finalizeRecordingApplication`: shared included-root policy; no reassigning detected notes; existing explicit review/identity checks retained.
- `projectHistory.applySnapshot`: validates undo/redo and cancelled edit replay without rewriting snapshots. Ordinary actions and BATCH_EDIT pass through the reducer wrapper.
- `deserializeProject`: validates session restore and archive import after decoding; keeps both roots. `serializeProject` persists optional inclusion and all retained audio.
- `restoreLibrarySamples`: validates multisample preset loads. Existing serialization retains optional inclusion and all loaded audio.
- `importProjectArchive` delegates to `deserializeProject`; archive backups remain permitted with conflicts so users can preserve/transfer unresolved work. Device exports are blocked. Archive reference validation accepts only boolean inclusion when present.
- UI: import review uses the shared policy; table/focus use the central conflict result; keyboard uses central ranges and accessible warning markers. Focus/table root edits use the shared choice dialog. Exclusion/removal/root correction clears derived conflicts.
- Device exports: `buildDeviceExportPreflight` emits named note/zone errors for editor preflight and library preflight. `planMultisampleSamples` validates independently and uses shared ranges for direct editor generation. Library single/batch both preflight via `libraryBatchExport` and then use that generator.
- Fallback `useFileUpload.handleMultisampleUpload`: explicit-root collisions use the same choice dialog, rendered by `MultisampleTool`. Candidate root detection reuses the reducer; cancellation does not dispatch a load. Normal untargeted fallback imports retain conflicting detected roots and show the derived flags.
- `sessionStorage.ts` is an unused legacy localStorage writer, not an active recovery/load path. A production-source import search found no consumers; the active session hook imports `sessionStorageIndexedDB`. It is not modified.

## Gates

Verified source/test head: `8a54596` (report-only closeout follows).

| Gate | Result |
|---|---|
| Fresh `npm run build` | PASS, including TypeScript, Vite and PWA verifier |
| `npm run check` after fresh build | PASS: 133 files, **1,437 unit tests**, typecheck, lint, production build, PWA verification |
| `npm run format:check` | PASS, all matched source/test files |
| Touched production Chromium spec | **7 passed, 0 failed, 0 flaky**, 9.9 s, retries 0; `npm run test:e2e:production -- tests/e2e/multisample-table-audit.spec.ts --project=chromium --workers=2` |
| `CI=1 npm run test:visual` | **12 passed, 0 failed**, 38.3 s; no snapshots changed |
| Full Chromium and other-browser functional matrix | Not run under the brief's high-load exception. One-minute load was **28.34** before initial browser run, **33.19** before final Chromium, **25.90** before visual. CI on the lead-pushed head is authoritative. |
| Diff / scope | `git diff --check 2c818ae` PASS. Only source, tests/fixtures and this report changed. No forbidden paths, pushes or model CLIs. |

Initial browser attempt: 6 passed / 1 failed. The sole failure was the new test's ambiguous `/close/i` action locator, which matched two buttons. It now targets `Close export preflight` exactly; no assertion or timeout changed. The final run passed. A final-build attempt caught two unsupported Testing Library `exact` options in the new fallback test; these options were removed (string names already match exactly). The subsequent build/check/format run passed. No check failed again after its root-cause fix.

Before **each** of the three Playwright runs, all 62 existing `output/playwright/` files were copied and verified by SHA256. After each run the entire folder was restored and every original relative-path hash matched. Backups/manifests (local ephemeral evidence):

- initial Chromium: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5a-playwright-7792e2sc/`;
- final Chromium: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5a-playwright-694ewcdm/`;
- visual: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5a-playwright-s5ou808r/`.

Each contains `hashes.json` and the original tree. Logs: `/tmp/n5a-build-final.log`, `/tmp/n5a-check-final.log`, `/tmp/n5a-format-final.log`, `/tmp/n5a-e2e-final.log`, `/tmp/n5a-visual.log`. These are local evidence, not committed output.

## Dispositions and handoff

Implementation and local verification are ready for lead review; N5a is **not claimed accepted**. Cold SPEC/STANDARDS review, the test-first archive disposition, push and authoritative CI remain with the lead. No subagents or other model CLIs were started. STATUS/GRAPH, `.github/`, visual snapshots and `output/` remain untouched by commits. Working tree retains only the pre-existing untracked `output/playwright/opxy-light-20260930/`.

All pre-existing test assertions remain unchanged (the final diff against `2c818ae` has zero deleted lines in pre-existing test files). New action locators were made more precise as described above. No baseline was refreshed. No independent device acceptance is claimed. Vault milestone updates remain with the integration owner, outside this worker's allowed write scope.

Additional test/fixture commits: `264c829` (frozen fixtures, UI browser journeys and report), `8a54596` (actual IndexedDB session/library round trips and type-correct fallback assertions). All implementation and red/fix commit SHAs are listed in the table above. The lead can reproduce each red commit and then its corresponding fix from the assigned branch.
