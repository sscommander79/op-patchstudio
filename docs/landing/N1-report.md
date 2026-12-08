# N1 reconciliation report

Status: IN PROGRESS. Start HEAD verified: `1afb426a9bb74f40d884c2929da4cca8448b3045`; branch `harness/studio-landing`. No snapshots updated. Untracked output/ preserved and excluded from staging.

## Baseline failing tests

The supplied inventory contains 178 tests. Pending rows are deliberately unclassified until investigated; they are not claimed resolved. Titles are matched independently of reformatted line numbers.

| Spec file | Full title | Baseline failure | Classification | Evidence | Resolution |
| --- | --- | --- | --- | --- | --- |
| tests/e2e/audio-import.spec.ts | actual codec files stay truthful through chooser review, one Apply, and Undo | Hidden table/tray entry or obsolete combined pad heading | Obsolete expectation | `cab49ea` DrumTool.tsx advanced/table hunk; DrumFocusWorkspace.tsx compact identity and Organize panel hunk | PASS; current entry, same pad identity/audio/undo checks
| tests/e2e/audio-import.spec.ts | desktop row multi-chooser is one reviewed batch with collision-free explicit pads | Hidden table/tray entry or obsolete combined pad heading | Obsolete expectation | `cab49ea` DrumTool.tsx advanced/table hunk; DrumFocusWorkspace.tsx compact identity and Organize panel hunk | PASS; current entry, same pad identity/audio/undo checks
| tests/e2e/audio-import.spec.ts | one sound added after selecting SD2 loads into SD2 rather than the first matching snare pad | Hidden table/tray entry or obsolete combined pad heading | Obsolete expectation | `cab49ea` DrumTool.tsx advanced/table hunk; DrumFocusWorkspace.tsx compact identity and Organize panel hunk | PASS; current entry, same pad identity/audio/undo checks
| tests/e2e/audio-import.spec.ts | Replace on a loaded pad proposes that pad and applies the replacement | Hidden table/tray entry or obsolete combined pad heading | Obsolete expectation | `cab49ea` DrumTool.tsx advanced/table hunk; DrumFocusWorkspace.tsx compact identity and Organize panel hunk | PASS; current entry, same pad identity/audio/undo checks
| tests/e2e/audio-settings-audit.spec.ts | drum audio output controls and normalization retain Undo behavior | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/dark-settings-contrast.spec.ts | field dark › drum bulk edit: the enabled Apply action reads as enabled | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/dark-settings-contrast.spec.ts | field light › drum bulk edit: the enabled Apply action reads as enabled | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/dark-settings-contrast.spec.ts | opxy dark › drum bulk edit: the enabled Apply action reads as enabled | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/dark-settings-contrast.spec.ts | opxy light › drum bulk edit: the enabled Apply action reads as enabled | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/demo-control-audit.spec.ts | first preset guide exports through preflight and remembers dismissal | Demo button hidden in closed disclosure | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494; DrumFocusWorkspace.tsx compact Undo | PASS; open Advanced settings; scope project Undo |
| tests/e2e/demo-control-audit.spec.ts | demo add replace cancel and Undo preserve the existing instrument | Demo button hidden in closed disclosure | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494; DrumFocusWorkspace.tsx compact Undo | PASS; open Advanced settings; scope project Undo |
| tests/e2e/drum-approved-journey.spec.ts | approved desktop journey preserves edits and exports a real OP-XY kit | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-pad-access.spec.ts | loaded labels remain legible on the narrow drum keys | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-pad-access.spec.ts | all desktop drum pads remain reachable at 1280px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-pad-access.spec.ts | all desktop drum pads remain reachable at 770px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-pad-access.spec.ts | all desktop drum pads remain reachable at 900px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-pad-access.spec.ts | desktop drum workbench keeps both banks beside the editor at 1024px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-pad-access.spec.ts | desktop drum workbench keeps both banks beside the editor at 1440px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-pad-access.spec.ts | phone bank controls still expose all 24 drum slots | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-row-actions-audit.spec.ts | drum 1440px row Play Record Slice and settings preview retain the instrument | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/drum-row-actions-audit.spec.ts | drum 390px row Play Record Slice and settings preview retain the instrument | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px field dark › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px field light › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px opxy dark › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px opxy light › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px field dark › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px field light › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px opxy dark › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px opxy light › drum kit from empty to demo, with every cancelled dialog leaving the kit intact | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px field dark › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px field light › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px opxy dark › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px opxy light › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px field dark › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px field light › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px opxy dark › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px opxy light › multisample from empty to loaded, loop review, zoom, settings and export | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px field dark › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px field light › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px opxy dark › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 1440px opxy light › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px field dark › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px field light › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px opxy dark › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | 390px opxy light › library, opted-in feedback and support content, and restoring saved work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | simulated 200% text size (root font-size CSS, not browser zoom) at 1440px keeps actions reachable | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | simulated 200% text size (root font-size CSS, not browser zoom) at 390px keeps actions reachable | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | keyboard › 1440px: export, demo and confirmation dialogs trap focus, default to the safe action and return focus | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/exhaustive-surfaces.spec.ts | keyboard › 390px: preset details return focus, and the restore decision cannot be dismissed with Escape | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | a failed autosave offers a retry that saves the current work | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | library reload restores saved multisample settings and keeps the drum kit | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | portable project restores sparse audio and its import can be undone | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | keyboard undo and redo restore whole audio loads without changing pad banks | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | preset import undoes atomically and confirmation keeps project shortcuts blocked | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | malformed project backup leaves the current sparse project untouched | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | a kit with empty pads exports the same pad assignments | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | same-name samples remain distinct audio files in the downloaded kit | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | imported multisample settings survive the real upload and export flow | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/export-workflow.spec.ts | an older saved session can be restored after reload with its pad assignments | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | drum import rejects malformed OP-1 files, auditions unassigned audio, and opens setup help | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | mobile empty drum table browse loads the chosen pad | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | multisample import inclusion and root edits commit together and Undo | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | export preflight edits name and includes unassigned sound only when requested | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | multisample zone selection and note naming do not change roots | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | multisample empty table 1440px browse and waveform draft cancellation | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | multisample empty table 390px browse and waveform draft cancellation | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | an empty multisample key selects the root for the nearby Add sounds chooser | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | sample settings waveform drag is saved once and Undo restores markers | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/file-entry-audit.spec.ts | drum Add a folder reviews files and Cancel keeps the empty instrument | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/final-coverage-gaps.spec.ts | drum focus: Zoom and edit waveform saves a shorter playback end, and Replace opens a chooser that swaps the pad sound | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/final-coverage-gaps.spec.ts | multisample focus: Zoom and edit waveform opens the loop editor, and Cancel discards a changed marker | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/final-coverage-gaps.spec.ts | an empty keyboard note targets the adjacent Add sounds chooser and imports at that original note | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/final-coverage-gaps.spec.ts | a search miss in Favorites can switch to all presets and clear the query without losing the saved favorite | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/final-coverage-gaps.spec.ts | focused drum audition starts audio and direction changes are undoable | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/final-coverage-gaps.spec.ts | transfer instrument choice retargets the file actions without losing either project, and Save to library saves the chosen one | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/final-coverage-gaps.spec.ts | transfer Back up project downloads an archive that Open project restores over a later edit | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/focus-control-audit.spec.ts | focused drum moves a sound to an empty pad then Undo restores its position | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/focus-control-audit.spec.ts | focused drum clear cancellation preserves sound and confirmation is undoable | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/focus-control-audit.spec.ts | focused drum controls persist modes trim and slider gestures with Undo | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/focus-entry-audit.spec.ts | drum focus import record and clear entry points preserve reviewed audio | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/focus-entry-audit.spec.ts | multisample focus import record and clear entry points preserve reviewed audio | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/instrument-utility-audit.spec.ts | drum clear reset defaults and pin controls preserve Undo and persistence | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/instrument-utility-audit.spec.ts | multisample clear reset defaults and pin controls preserve Undo and persistence | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 150% field dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 150% field light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 150% opxy dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 150% opxy light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 200% field dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 200% field light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 200% opxy dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 1440px 200% opxy light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 150% field dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 150% field light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 150% opxy dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 150% opxy light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | PASS; explicit Advanced settings entry |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 200% field dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | Entry repaired; product overflow remains (43px) |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 200% field light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | Entry repaired; product overflow remains (43px) |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 200% opxy dark | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | Entry repaired; product overflow remains (43px) |
| tests/e2e/large-text-controls.spec.ts | readable toolbar 390px 200% opxy light | Load demo kit hidden | Obsolete expectation | `cab49ea` DrumTool.tsx @@ -524 +494 | Entry repaired; product overflow remains (43px) |
| tests/e2e/library-collections.spec.ts | collections retain mixed presets and export every member despite a search filter | Obsolete import-note selector | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/library-control-audit.spec.ts | library 1440px cancel details collections download and confirmed deletion | Hidden demo loader | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/library-control-audit.spec.ts | library 390px cancel details collections download and confirmed deletion | Hidden demo loader | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/library-order-audit.spec.ts | library 1440px favorites and collection down/remove retain saved presets | Hidden demo loader | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/library-order-audit.spec.ts | library 390px favorites and collection down/remove retain saved presets | Hidden demo loader | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/library-workflow.spec.ts | library details persist and sample previews leave the working instrument unchanged | Obsolete import-note selector | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/loop-editor.spec.ts | portrait touch opens the responsive editor without a rotation gate | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/loop-editor.spec.ts | drum table opens the same frame editor and Cancel preserves its markers | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/loop-editor.spec.ts | waveform surface opens zoom and Escape preserves existing markers | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/loop-editor.spec.ts | explicit 48 kHz source-to-44.1 kHz export contract › zoom editor saves one atomic half-open edit and exports real converted loop bytes | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/marker-actions-audit.spec.ts | drum zero-crossing action changes markers atomically and Undo restores them | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/marker-actions-audit.spec.ts | multisample zero-crossing action changes markers atomically and Undo restores them | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/mobile-row-drop-audit.spec.ts | dropping onto an occupied mobile multisample row requires review and Cancel preserves it | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/modal-cancellation-audit.spec.ts | Escape discards demo and library dialog drafts without changing saved content | Hidden demo loader | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/multisample-table-audit.spec.ts | multisample table 1440px supports keyboard audition | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/multisample-table-audit.spec.ts | multisample table 1440px supports keyboard audition while the audio clock advances | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/multisample-table-audit.spec.ts | multisample table 390px supports keyboard audition | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/multisample-table-audit.spec.ts | multisample table 1440px root editing replace clear and Undo | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/multisample-table-audit.spec.ts | multisample table 390px root editing replace clear and Undo | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/navigation-recovery-regressions.spec.ts | footer Feedback and Support pages are reachable and returning preserves both instruments and edits | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/navigation-recovery-regressions.spec.ts | a support hash cannot bypass a pending audio import review | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/navigation-recovery-regressions.spec.ts | a blanked drum Focus playback end restores the last valid trim on blur and a real edit stays undoable | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/recording.spec.ts | manual Start and Stop can repeat, and Cancel releases every input without changing the project | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/recording.spec.ts | recorder keeps actions visible and owns discard focus at 1280px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/recording.spec.ts | recorder keeps actions visible and owns discard focus at 390px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/recording.spec.ts | records two sound-triggered PCM takes, applies one, preserves one, and archives exact recording metadata | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/remaining-surfaces.spec.ts | remaining surfaces 1440px field light › each of the five multisampling guide disclosures opens, explains and closes | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/remaining-surfaces.spec.ts | remaining surfaces 390px opxy dark › each of the five multisampling guide disclosures opens, explains and closes | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/remaining-surfaces.spec.ts | remaining surfaces 1440px field light › import review asks for an unknown pitch, shows file details, honours include, and Cancel keeps the project | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/remaining-surfaces.spec.ts | remaining surfaces 390px opxy dark › import review asks for an unknown pitch, shows file details, honours include, and Cancel keeps the project | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/remaining-surfaces.spec.ts | remaining surfaces 1440px field light › library favorites, search miss and empty collection each explain themselves and lead back to all presets | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/remaining-surfaces.spec.ts | remaining surfaces 390px opxy dark › library favorites, search miss and empty collection each explain themselves and lead back to all presets | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/settings-control-audit.spec.ts | drum: every visible preset slider supports keyboard change and undo | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/settings-control-audit.spec.ts | drum: every persisted preset select option is editable and undoable | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/shell-utility-audit.spec.ts | start new discards the offered session while retaining library presets | Hidden demo loader | Obsolete expectation | `cab49ea` AudioImportProvider.tsx NoteSuggestion hunk / DrumTool.tsx advanced disclosure hunk | PASS; explicit current entry path
| tests/e2e/slicing.spec.ts | slice source, live clock mark, apply, export, undo, and portable provenance round trip | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/slicing.spec.ts | edited slicing session survives browser Back until explicitly discarded | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/slicing.spec.ts | slicer groups, disclosure keyboard access and fixed footer at 1280x720 | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/slicing.spec.ts | slicer groups, disclosure keyboard access and fixed footer at 390x640 | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/slicing.spec.ts | direct slice replacement and existing-pad unassignment preserve originals, cancel, and atomic Undo/Redo | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-appearance.spec.ts | studio appearance › switching with an edited demo kit keeps route, samples, edits, undo and focus | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-appearance.spec.ts | studio appearance › waveform canvases repaint with the new appearance tokens | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-appearance.spec.ts | studio appearance › multisample: switching keeps the imported zone, a root-note edit and its undo | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-design-contract.spec.ts | unified launch surface › task calls to action open their tools directly; setup guidance stays optional | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-design-contract.spec.ts | unified launch surface › semantic colour: neutral actions, cyan loaded, orange selected, red destructive | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-design-contract.spec.ts | narrow launch and drum workbench › desktop drum workbench at 1024px: compact header zone, stacked banks left, editor right, quiet EMPTY labels | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-design-contract.spec.ts | narrow launch and drum workbench › desktop drum workbench at 1440px: compact header zone, stacked banks left, editor right, quiet EMPTY labels | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-design-contract.spec.ts | narrow launch and drum workbench › drum workbench collapses to one column without overflow at 390px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-design-contract.spec.ts | narrow launch and drum workbench › drum workbench collapses to one column without overflow at 900px | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-light-appearance.spec.ts | OP-XY light appearance › 1440px › drum editor: empty, demo loaded, selection, settings, dialogs | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-light-appearance.spec.ts | OP-XY light appearance › 390px › drum editor: empty, demo loaded, selection, settings, dialogs | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-light-appearance.spec.ts | OP-XY light appearance › 1440px › multisample editor: empty, loaded zone, MIDI panel, settings, recorder | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-light-appearance.spec.ts | OP-XY light appearance › 390px › multisample editor: empty, loaded zone, MIDI panel, settings, recorder | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-light-appearance.spec.ts | OP-XY light appearance › 1440px › library: empty and saved entry with selection | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-light-appearance.spec.ts | OP-XY light appearance › 390px › library: empty and saved entry with selection | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-light-appearance.spec.ts | OP-XY light appearance › 1056px: loaded focus editors fit their column; bulk edit keeps heading and actions in view | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/studio-workspace.spec.ts | Studio Seed plays, edits atomically, restores, and exports its sparse ten-voice map | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/table-control-audit.spec.ts | drum table 1440px clear and undo restore a loaded pad | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/table-control-audit.spec.ts | drum table 390px clear and undo restore a loaded pad | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/table-control-audit.spec.ts | bulk editing all ten demo sounds is one undoable operation | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/table-control-audit.spec.ts | drum table 1440px settings Save Cancel and Undo preserve edits | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/table-control-audit.spec.ts | drum table 390px settings Save Cancel and Undo preserve edits | Not yet reproduced | Pending investigation | Pending | Unresolved |
| tests/e2e/ux-journeys.spec.ts | one recording uses musical import review and finishes in the editable instrument | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1024px field dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1024px field light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1024px opxy dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1024px opxy light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1440px field dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1440px field light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1440px opxy dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 1440px opxy light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 390px field dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 390px field light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 390px opxy dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 390px opxy light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 768px field dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 768px field light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 768px opxy dark | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained
| tests/e2e/ux-journeys.spec.ts | populated instrument fits 768px opxy light | Hidden processing disclosure / obsolete recorded-note picker | Obsolete expectation | `cab49ea` DrumTool.tsx Advanced settings hunk; AudioImportProvider.tsx NoteSuggestion hunk | PASS; current disclosure/key confirmation path, original behavior retained

## Changed assertions: old versus new

No behavioral assertions changed in batch 1. Entry actions only:

| File | Old | New | Reason |
| --- | --- | --- | --- |
| demo-control-audit.spec.ts (both tests) | Click exact Load demo kit | Click exact text Advanced settings +, then same exact Load demo kit | cab49ea moves StudioDemoLoader under closed details; native summary has no button role in Chromium accessibility tree |
| demo-control-audit.spec.ts (two Undo clicks) | page exact Undo button | exact Instrument project controls region → exact Undo button | cab49ea adds compact editor Undo; narrowed locator preserves original project action |
| dev-origin/stale-worker.spec.ts | Click exact Load demo kit | Click exact text Advanced settings +, then same exact Load demo kit | Same disclosure move; all worker, data and cache assertions retained |

## Deleted tests or assertions

None.

## Lost-functionality restorations

None so far. Demo loader remains reachable; no src changes needed.

## Visual failures

Not yet run. No snapshot updates authorized on this machine.

## Product regressions needing a decision

At 390px, 200% text size, all four appearance/theme cases fail the preserved zero-horizontal-overflow assertion: expected <= 0, received 43. The 12 other large-text cases pass. The capability is reachable; this is a layout regression, not permission to loosen the assertion. No src fix made because allowed src changes are entry-point restorations only. Reproduction: `PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/large-text-controls.spec.ts --project=chromium --workers=4`; `4 failed`, `12 passed (5.6s)`.

## Final gate results

Final gates not yet run; N1 is not complete.

Batch 1 verification:

- Production Chromium demo-control-audit.spec.ts: `2 passed (3.0s)`; exit 0, no retries.
- `npm run test:e2e:dev-origin`: `1 passed (9.1s)`; exit 0, no retries.
- Initial exploratory button-role locator was invalid for native summary; corrected to exact visible text. A follow-up demo run exposed duplicate Undo and narrowed its region. No timeouts changed.

## Progress and next batch

Batch 1: 18 obsolete expectations classified from the 178-test Chromium baseline (14 pass, 4 expose product failures), plus the separate dev-origin CI baseline. 160 baseline tests pending. Next: shared drum setup/entry paths and layout specifications; then remaining CI profiles and visual evidence. No push or integration performed.

Batch 2: large-text-controls opens the exact Advanced settings disclosure before loading the demo; every assertion remains byte-for-byte unchanged. 16 more baseline cases classified obsolete expectation at their original blocking entry, 12 now pass and 4 expose the product regression above. Batch command exit 1. All test failures retained.

Batch 3: production Chromium library-workflow, library-collections, library-control-audit, library-order-audit, shell-utility-audit and modal-cancellation-audit: `11 passed (9.8s)`, exit 0. Eight baseline failures resolved. No original assertions removed or changed. Five specs add only an exact Advanced settings disclosure click. Shared applyAudioImport now waits for pitch analysis, opens No, choose another key when offered, and explicitly selects Assign key for <filename> instead of looking for nonexistent Recorded note for selectors. Original review-ready, Apply-enabled and closed-dialog assertions remain unchanged; the helper adds a wait for the analysis status to disappear. Evidence: cab49ea introduces NoteSuggestion with pickerLabel Assign key for and onConfirm, replacing the recorded-note UI.

Current totals before subsequent batches: 26 baseline cases classified Obsolete expectation; 22 pass, 4 expose the layout regression. 152 pending. No intentional removals or lost-functionality restorations classified.

Batch 4 verification: production Chromium ux-journeys, audio-settings-audit, settings-control-audit, library-workflow and library-collections: `30 passed (17.8s)`, exit 0. Twenty further baseline cases pass. The initial key-picker helper could observe an absent analysis status before the review row mounted; it now waits for either the exact suggestion-rejection action or the exact file-specific picker before checking the original analysis-hidden assertion. No timeout increased. The processing helper opens its new enclosing Advanced settings disclosure when necessary. Settings Undo clicks narrow to the exact Instrument project controls region.

| Changed assertion | Old | New | Preserved outcome |
| --- | --- | --- | --- |
| ux-journeys: one recording uses musical import review | `expect(review.getByLabel('Recorded note for original-44100.wav')).toHaveValue('')` | `expect(await importKeyPicker(page, 'original-44100.wav')).toHaveValue('')` | The manual original-key picker starts unselected; inclusion remains disabled until explicit selection. All inclusion, loaded-zone, library, geometry and original-note assertions remain. |

Totals after batch 4: 46 obsolete expectations classified (42 pass; 4 expose product overflow); 132 baseline cases pending. Lost functionality 0; intentional removal 0. No deletions.

G-local: `npm run check` exit 0: `Tests 1343 passed (1343)`; production build and PWA verify passed (`Verified 91 unique precache URLs`). This covers the current product source, which this task has not changed.

## Visual batch evidence

`CI=1 npm run test:visual` exit 1: `12 failed`. CI=1 disables writing missing snapshots; no snapshot images changed. The first run also exposed hidden demo-loader locators; after explicit disclosure entry/exit, all 12 tests reach the original screenshot comparison and fail there. Native screenshots were compared without changing thresholds. Platform rendering differences remain possible; only CI/macOS-15 artifacts can settle exact pixels.

| Test | Classification | Expected difference |
| --- | --- | --- |
| desktop light › launch | Obsolete expectation (visual baseline; pending CI review) | Approved source-choice copy and launch geometry; local platform rendering may contribute. |
| desktop light › empty drum workbench | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |
| desktop light › drum workbench with the Studio Seed kit | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |
| narrow light › launch | Obsolete expectation (visual baseline; pending CI review) | Approved source-choice copy and launch geometry; local platform rendering may contribute. |
| narrow light › empty drum workbench | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |
| narrow light › drum workbench with the Studio Seed kit | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |
| desktop dark › launch | Obsolete expectation (visual baseline; pending CI review) | Approved source-choice copy and launch geometry; local platform rendering may contribute. |
| desktop dark › empty drum workbench | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |
| desktop dark › drum workbench with the Studio Seed kit | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |
| narrow dark › launch | Obsolete expectation (visual baseline; pending CI review) | Approved source-choice copy and launch geometry; local platform rendering may contribute. |
| narrow dark › empty drum workbench | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |
| narrow dark › drum workbench with the Studio Seed kit | Obsolete expectation (visual baseline; pending CI review) | Approved keyboard-shaped banks and compact focused editor replace the old stacked-bank/editor layout; advanced guides remain collapsed. |

Visual test entry actions only: empty workbench opens Advanced settings, retains the exact Load demo kit visibility assertion, then closes the disclosure before capture. Loaded workbench opens Advanced settings, clicks the exact demo action, retains loaded-count and notification-hidden assertions, then closes it before capture. Screenshot assertions and all images unchanged. Evidence: cab49ea DrumTool.tsx replaces studio-editor-stage with drum-design phase screens and closed Advanced settings; StudioShell launch-source copy hunk.

Batch 6: audio-import.spec.ts production Chromium: `7 passed (4.1s)`, exit 0. Four baseline failures resolved. Organize opens the existing unassigned tray; Advanced settings reveals Table; project Undo is narrowed by region. No behavioral assertion removed.

| Assertion old | Assertion new (side by side equivalent) |
| --- | --- |
| heading `Pad 4 · snare.wav` visible | Focused sample editor exact heading `snare.wav` visible AND exact identity `SD2 · key 04` visible |
| heading `Pad 3 · Empty` visible | Focused sample editor exact heading `No sound assigned` visible AND exact identity `SD1 · key 03` visible |
| heading `Pad 3 · old-snare.wav` visible | Focused sample editor exact heading `old-snare.wav` visible AND exact identity `SD1 · key 03` visible |
| heading `Pad 3 · new-snare.wav` visible | Focused sample editor exact heading `new-snare.wav` visible AND exact identity `SD1 · key 03` visible |

Evidence: cab49ea compact DrumFocusWorkspace splits numbered identity paragraph from filename h2; the test keeps both checks rather than accepting a filename on the wrong pad. Source/header/export/atomic undo assertions unchanged. Totals: 50 obsolete expectations classified (46 pass; 4 product overflow), 128 pending. Chromium full diagnostic was interrupted with exit 130 once hidden entry failures were established; it is not a completed gate and does not establish full-suite counts. `npm run format:check` exit 0: `All matched files use Prettier code style!`.
