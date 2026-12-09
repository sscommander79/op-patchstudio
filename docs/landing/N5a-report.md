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

The new UI test needed to reopen Change assignment after cancel (the editor intentionally closes that control). The assertion was retained; the missing user action was added. No existing assertion was deleted or weakened. Existing assertions are unchanged; additions strengthen coverage. Table wrapper indentation was narrowed back to the original structure.

## Legacy fixtures

Frozen synthetic fixtures in `tests/fixtures/n5a/`: session v1 JSON with both audio blobs, library JSON with both audio blobs, and portable archive base64. These use the pre-inclusion schema: two included-by-default zones rooted at MIDI 60, no stored conflict status. They are generated fixtures, not owner-supplied/device data. Persistence tests check input metadata and audio bytes unchanged, both roots retained, device export blocked, and save/reload still conflicted. Excluded audio also survives session/archive round trips. Playwright restores the frozen session through IndexedDB and resolves it in the UI.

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
- `sessionStorage.ts` is an unused legacy localStorage writer, not the active recovery path (active hook imports IndexedDB manager); disposition to confirm in final audit.

## Gates

Pending final integrated gates. Fresh production build passed initially. Browser and visual runs will back up/restore `output/playwright/` and verify every original file hash. Snapshots will not be updated. CI remains authoritative on the lead-pushed head.
