# N5 (a) — multisample root-note invariant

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
