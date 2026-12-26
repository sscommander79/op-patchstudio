# Studio next: task graph (v5)

Source of truth for this autonomous run. Owner: Steven. Lead: Claude (coordinates, integrates, verifies; does not write product code).
Started 2026-12-23. Method: `harness-lite`. Claude builds; Codex reviews cold. Live status: `STATUS.md` next to this file.
v2 revises v1 after plan review round 1 (SPEC 6 blockers / 8 should-fix; STANDARDS 7 / 10; all accepted). v3 revises v2 after round 2 (SPEC 1 / 5; STANDARDS 2 / 5; all accepted). v4 revises v3 after round 3 (SPEC 1 / 2; STANDARDS 2 / 2; all accepted). v5 revises v4 after round 4 (SPEC 0 / 2; STANDARDS 1 / 1; all accepted).

## Goal

Deliver nine owner-approved changes on top of the landing candidate `57f0fe8`, without changing that candidate.
Branch `harness/studio-next`; draft PR on the fork `sscommander79/op-patchstudio`, stacked on `harness/studio-landing`.

- **Complete** = all nine outcomes delivered, every gate green on one exact SHA, all reviews recorded, G-instruments passed on that SHA. State: "ready for owner check".
- **Partial** = one or more outcomes dropped. The run still finishes the rest, and the report and PR open with what is missing and why. Partial is never reported as complete.

Nothing is merged to `main` in this run. Nothing goes upstream.

## The loop

Per node:
1. **Build**, test first: a failing test for the behaviour, then the change. Own worktree and branch, from the current green integration SHA.
2. **Self-gate**: G-node.
3. **Cold review** by Codex on a packet, one call per axis. The lead verifies findings against the source.
4. **Fix** in the same builder thread; return to 2.
5. **Exit** only when the latest round on every required axis covers the exact final manifest and has **zero blockers**, and either has zero should-fixes or is at least the second round. Should-fixes still open then are logged with a reason. Any code change after a review, however small, needs a fresh review of the new manifest.
6. **Integrate**: merge commit into `harness/studio-next`; record the commit and the preceding green SHA in `STATUS.md`. Then G-wave, push, G-ci.

If a merge needs conflict resolution in product code, the node's builder does it on its branch and the result is reviewed.

**Stop rules (no owner question; other nodes continue):**
- A blocker still open after two review rounds, or the same gate failing twice after fixes: one independent diagnosis (X-ASTRA-DIAG, advice only, no code), then one more fix and review. If that still fails, drop the node. Counters belong to the node and carry across repairs.
- **Dropping an unmerged node:** do not merge; keep its branch.
- **Dropping a merged node:** `STATUS.md` lists every integration and repair commit against the node that caused it. Revert that node's complete list, plus the lists of every node that functionally needs it (for F3, only the commits that need S2), newest first (merges against the integration parent). Then check that the diff from the base contains only retained work, and rerun G-wave and G-ci. If the revert is not clean, or later retained work touched the same lines, it is a repair with its own review.
- **G0 and Q0 are never dropped.** G-wave needs G0; F2 and F3 need Q0. If either exhausts its repairs, integration stops there and stays blocked until it is solved; independent builds and reviews continue on their branches, and the run is reported as incomplete.
- **Order is not need.** The table separates nodes that functionally need each other from nodes that only share files. When a node is dropped, only nodes that need it are blocked (transitively) and marked "blocked by <node>". Nodes that merely came after it continue from the last green SHA.
- Z always runs, on whatever was retained, and lists dropped and blocked outcomes as such.
- Code that contradicts this plan: the builder reports; the lead decides and records it.
- Only physical checks (OP-XY, iPhone, listening) go to the owner.

## Gates

- **G-node:** `npm run check` exits 0, plus every e2e spec the node adds or touches, run under the config that actually executes it. The builder reports executed and skipped counts; a skipped test is not evidence. Recording specs need `playwright.recording-device.config.ts`; stem specs need `playwright.stem-recording.config.ts`.
- **G-wave:** `npm run check`; full Chromium production e2e; recording, stem-recording, storage-integration and dev-origin suites, with the environment CI gives them. 0 failed. Every applicable recording test must be shown, by name, to have **run and passed in some configuration**; a skip in the ordinary suite is acceptable only when the same test ran in another. Node G0 closes the one known gap.
- **G-ci:** the `Quality` push run on the exact SHA with these six jobs green: quality-and-chromium, macos-visual, and browser-regressions for firefox, webkit, Mobile Chrome and Mobile Safari. The scheduled/manual matrix is not part of the gate. For the final SHA, the PR run on the merge result with `harness/studio-landing` must also be green. At most one rerun per job, with a written infrastructure cause. If a runner is not acquired within 60 minutes the node is "awaiting CI": work may continue, but the run cannot be complete until it is green.
- **G-instruments:** see Z. IAC Bus 1 and Loopback Audio 2 are one shared resource: only one job uses them at a time, and only the sampler lane or the lead.
- **Port lock:** Playwright uses fixed port 5187. Every run, by anyone, goes through `lockf -k "$HOME/.harness/opstudio-e2e.lock" <command>`.
- **Test integrity:** no test is deleted, skipped or weakened. A changed assertion is shown old/new in the packet with its reason. A visual baseline changes only for an intended difference, one image at a time, with before/after shown to the reviewer.

## Rules for every node

- New user-facing text is plain language and follows existing Studio styles. New controls work at 390 px, by keyboard and with a screen reader; targets are at least 44 px.
- Old sessions, library presets and archives keep loading. No stored-format change unless the node says so.
- No network use, no new runtime dependency, no absolute paths, no `console.log`, no `any`.
- Builders commit on their own branch, stage files by name, never push, never add `output/`.
- A node may touch a file not listed only when its criteria need it and no other running node owns it. Otherwise it reports.

## Waves

Tier: Standard = one STANDARDS review. Gated = separate SPEC and STANDARDS reviews.

| Wave | ID | Node | Route | Tier | Needs / only shares files with |
|---|---|---|---|---|---|
| 0 | G0 | Run the guided missing-note test in CI | C-SONNET-BUILD | Gated (test configuration) | – |
| 1 | Q0 | "Completed, silent" capture outcome (built first in the S1 thread, reviewed and integrated on its own) | C-OPUS-JUDGE | Gated | – |
| 1 | S1 | Smarter note endings | C-OPUS-JUDGE | Gated (sends MIDI) | Q0 |
| 1 | X2 | Library downloads during an export; bit-depth notes | C-SONNET-BUILD | Gated (reads stored data) | – |
| 1 | F1 | Automatic loop finder | C-OPUS-JUDGE | Standard | – |
| 1 | P1 | Background processing and announcements | C-OPUS-JUDGE | Gated (project data and Undo) | – |
| 2 | X1 | Recording and replacing on an excluded zone | C-OPUS-JUDGE | Gated (project data and Undo) | – / S1, P1 |
| 3 | S2 | Wrong-octave warning | C-OPUS-JUDGE | Gated | – / S1, X1 |
| 4 | F2 | Auto-sample drum kits | C-OPUS-JUDGE | Gated (sends MIDI) | Q0 / S1, X1, S2 |
| 5 | F3 | Sample several sounds in one run | C-OPUS-JUDGE | Gated (MIDI, library data) | Q0; S2 for octave warnings and corrections only / S1, F2 |
| 6 | Z | Integration, instrument evidence, owner sheet, draft PR | lead | Gated | whatever was retained |

Wave 1 ownership. Q0 and S1 (one builder): `src/audio/recording/**`, `AutoSamplingPanel.tsx`, `RecordingModal.tsx`. X2: `LibraryPage.tsx`, `libraryBatchExport.ts`, `libraryUtils.ts`, `projectSerialization.ts`, `deviceExportPreflight.ts`, `wavHeader.ts`, `floatSource.ts`. F1: `loopFinder.ts`, `loopEditing.ts`, `WaveformZoomModal.tsx`. P1: `audioCleanup.ts`, `fitToSize.ts`, `nativeAudioDecoder.ts`, `audio.ts`, `audioFormats.ts`, `audioImport.ts`, `AudioImportProvider.tsx`, `patchGeneration.ts`, encoders, `ProcessingDialog.tsx`, `FitToSize.tsx`, workers. G0 owns the Playwright recording configuration. Shared test helpers and any other configuration file: a node that must change one reports first. `src/styles/studio.css`: each node appends one marked block; the lead resolves order only.

### G0: recording coverage
- `tests/e2e/guided-missing-notes.spec.ts` runs and passes in `playwright.recording-device.config.ts` on a production build. If it fails because of a stale expectation or a product fault, report which, with evidence; do not weaken it.
- Built alongside wave 1 but integrated first. It stays whatever else is dropped.

### Q0: completed silence is its own outcome
- Today the capture core emits no take for all-zero audio and the sampler treats that as an error. Automatic capture reports "completed, silent" distinctly from a failed or interrupted capture. Manual discard and genuine interruptions keep today's behaviour, and so does what the user sees for a silent multisample note.
- Its commits come first on the S1 branch and stand alone with their tests. The lead branches `harness/next-q0` at the last of them; it has its own gates, reviews, merge commit and rollback entry, and is integrated before S1. S1 is then reviewed from Q0's commit. Dropping S1, merged or not, never removes Q0. A fix to Q0 is made on its branch and merged into S1's.

### S1: smarter note endings
- Option "Stop when the sound fades", on by default. After note-off, recording continues until the input stays below a fade threshold for a continuous window, or until the maximum tail. The existing Release tail value is that maximum. Option off: timing behaves as today.
- **Detection is frame-contiguous**, inside the capture processor/core, not inferred from meter messages, which are dropped while an acknowledgement is pending. A loud block between two meter messages must reset the window.
- **Quiet wait before each note happens while monitoring, before recording starts**, so the previous sound is neither recorded nor charged to the 20 s take limit. It is bounded; on timeout the note is still recorded, with a warning.
- The threshold works with a steady noise floor and with digital silence. Dips shorter than the window (tremolo, delay gaps) do not end a take.
- Take diagnostics are typed as **retry-required** (silent, clipped: today's behaviour) or **advisory** ("tail still sounding when recording stopped", "previous sound was still ringing at the start"). Advisory takes stay selected, do not enter the retry queue, and get their own wording. When a take has both kinds, retry-required wins for selection, retry and saving, and all warnings are still shown.
- **Capacity:** one shared conservative calculation covers the actual input rate (learned before the first note is sent), capture reservation, retained takes, the retained sound check, and what Apply later requires (`recordingApplication.ts` counts about three times PCM). A run that starts can always be applied. A refusal happens before any note is sent and names the setting to lower. Boundary tests at 48 and 96 kHz stereo.
- Stop, disconnect, page hidden and errors in every phase, including the new waits, attempt note-off once per owned note, send nothing afterwards, and release the route.
- Saved preferences without the new field load with the default.
- Tests use the real capture core with synthetic PCM: exponential decay, noise floor, tremolo, delay gap, drone, instant stop, delayed meter acknowledgement with a loud block in between, maximum-length take.
- Report on the unexplained Pigments result: in one run it faded in about 7 s; in another it stayed near −20 dBFS for 4 s after note-off. Say whether the app contributes, with evidence, or that it is still unexplained.

### X2: library downloads and bit-depth notes
- A single download requested while another export runs gives immediate visible and announced feedback, then runs once when the first finishes, or can be cancelled. No click is silently ignored; no double download. An export's cleanup never clears a newer export's controller or status. Warnings and failures of a finished export stay visible, labelled with its name, while the queued one runs and after it.
- Integer WAV sources above 24 valid bits exported at a lower depth show a note naming the source depth, including 25–31. Exactly 32 keeps today's wording.
- Legacy records whose original WAV header proves 24 valid bits in a 32-bit container get no false note. The true depth is resolved in memory during asynchronous restore (session, library and archive), using the existing WAV parser. Stored records are not rewritten. A missing or unreadable header keeps today's behaviour.
- Tests go through real restore and export for session, archive, library single and library batch: 24-in-32, 28 valid bits, 32-bit integer, float, unavailable header.

### F1: automatic loop finder
- In the waveform editor, "Find loop" proposes one to three loops for a multisample zone, best first. Choosing one moves the loop markers in the draft.
- **Preview really loops**: the draft loop repeats audibly at least twice even when the instrument's own loop setting is off. Preview changes no global setting. Cancel restores everything; Apply is one Undo step.
- If looping is off for the instrument, Apply says the loop will not be heard on export until it is turned on, with the existing control as the way to do that.
- Candidates match level, slope and waveform shape at the join on **both** channels, prefer the sustained part over the attack, stay inside the in/out range, and respect a minimum length.
- **Quality floor:** a fixed, documented join metric (normalised waveform difference around the join, per channel, worst channel counts) and one threshold used by both code and tests. Nothing worse than the threshold is offered.
- Positive fixtures (steady tone, harmonic tone, detuned pair, vibrato pad, stereo with different channels) must return at least one candidate under the threshold. Negative fixtures (drum hit, noise burst, fast decay, silence, very short buffer) return none, say so, and change nothing.
- Deterministic. A 20 s stereo sample keeps the page responsive and can be cancelled. A result for an older sample or range is ignored.

### P1: background processing and announcements
- The per-sample loops in cleanup, in Fit to size (conversion, quantising, encoding) and in PCM import decoding run in a worker. Browser-only operations (OfflineAudioContext rendering, native decoding fallback) stay where they must; they are already asynchronous.
- Boundary: transferable PCM plus plain metadata. Live project buffers, which Undo shares, are never transferred or detached. Decoder input needed by the resampled fallback is preserved.
- Fit still measures the bytes the real export generator produces, with exact parity against an actual export.
- Output is bit-identical to today's for every existing fixture.
- **Job safety:** each job has a generation and an abort signal that reaches the worker, including import decoding. Immediately before one atomic dispatch, sources are validated against current state and Undo eligibility is recalculated. Cancel, closing, session restore, a newer job or an edit during a job never lets a stale result apply; the user is told.
- Worker failure falls back to the main thread with the same result, and the fallback is observable in tests, so a worker that never runs cannot pass.
- Production e2e proves worker execution for cleanup, fit and decode, online and offline (precached), plus a forced-failure run.
- Measured in production Chromium on a large generated project: longest main-thread task before and after. Target under 250 ms during cleanup; if platform copying prevents it, report the measured limit.
- "Apply without Undo" is described by its warning text. Fit status is one always-mounted status region outside any `aria-busy` ancestor, and results are announced through it.

### X1: recording and replacing on an excluded zone
- For a valid, unchanged excluded zone, both recording onto it and "Choose replacement multisample" **succeed and replace exactly that zone**, including when it shares its key with included zones. Siblings are untouched, no zone is added, and it stays excluded. The dialog names the zone that will be replaced, not the included ones.
- Refusal is allowed only when the target really changed or capacity is really exceeded, with a specific message.
- The exact target identity travels from selection through preparation to commit in both paths (recorder and file import); it does not depend on root note or list position.
- Capacity and Undo retention are checked for the resulting project. Undo restores the previous audio in one step; if it cannot be retained, the user is told before committing.
- Tests: shared root, sole occupant, reordered zones, target changed meanwhile, target removed, full 24-zone project, Undo and redo, session reload.
- Included-zone behaviour is unchanged.

### S2: wrong-octave warning
- After an automatic take, the detector compares the heard note with the sent note. A confident difference of one or more semitones shows both on that take, with one action to use the heard note.
- When every confident take differs by the same amount, one action corrects them all. Corrections never create duplicate roots (within the tray or against the project) or roots outside 0–127; a conflict is explained and nothing changes.
- Nothing changes automatically. Low confidence, noise, chords and very short takes stay silent.
- **Identity:** each take keeps an immutable take ID and sent note, separate from its editable root. Retry replaces by take identity. Analysis results are bound to take, audio and section; a late result never overwrites a newer user decision. A successful retry keeps the root the user corrected and analyses the new audio; a failed retry leaves the previous take intact. Unfinished notes are tracked by the note requested, not by which roots are occupied, so correcting one take never hides a note that was not captured. Tests (through Apply and export): correct then retry, correct then recover an interrupted run, manual edit, removal, trim, bulk correction with a conflict, Apply.
- Detector: signals from 32.7 Hz to 2093 Hz, including harmonic-rich and weak-fundamental tones, resolve to the right note or give no answer. A wrong octave is a failure. To stop abstention hiding missing function, these must give a confident answer: sine, saw and square at C2, C3, C4, C5, and the recorded cases one and two octaves below the sent note.

### F2: auto-sample drum kits
- "Record notes automatically" is available for the drum instrument: first note (default 36), pads (1–24), consecutive notes. The note-to-pad mapping is shown before recording. Ranges beyond MIDI 127 are refused before anything is sent. Only drum pads count as destinations; multisample roots are irrelevant.
- **Silent pads do not stop the run.** They use the "completed, silent" outcome from Q0. Test audible → digital silence → audible through core and sampler together.
- The sound check can use any chosen pad, so an empty first pad does not block the run.
- **Each take carries its own destination**: pad, expected occupant, and replace decision. Apply revalidates all destinations and commits atomically as one Undo step. A silent, removed or unselected take leaves its pad alone and never shifts others. An occupied pad is never overwritten without an explicit choice for it.
- Tests assert the exported regions: gaps, occupied pads, occupant changed meanwhile, all 24 pads, Undo.
- Pitch warnings are off for drums. Manual drum recording and multisample auto-sampling are unchanged.

### F3: sample several sounds in one run
- The user lists 2–16 sounds with names and picks how the sound changes: MIDI program change (1–128 shown, 0–127 sent, optional bank select sent first, on the chosen channel), or pause so the user changes it by hand and continues.
- **Ownership:** one controller holds the MIDI route and capture exclusively from the first message to the last, including between sounds. After a program change it waits a bounded, adjustable loading time (default 2 s) before any note.
- `AutoSampler` returns structured outcomes; an error reported through a callback can never look like success to the controller.
- Each sound is recorded over the current range. Only usable takes (no retry-required diagnostic) are saved; omitted notes are listed; a sound with none is skipped. Advisory and wrong-octave warnings appear in the summary; roots are never corrected automatically. For a saved sound with confident differences, the summary offers the same corrections as S2 (one take, or all of them when the difference is consistent) on that exact saved preset, in one transaction, with the same conflict checks and without touching the open project. The summary tracks the revision each saved preset should have, starting at the save and advancing after each correction it makes, so several takes can be corrected one after another. A preset changed by anything else, or deleted, is refused with a reason. Tests: two corrections in a row, and an outside edit between them. These octave warnings and corrections are the only part of F3 that needs S2. They are built as separate commits behind one interface, so that if S2 is dropped only they are removed and multi-sound saving stays.
- **Detached save:** presets are built from the sound's own takes and default instrument settings through a path that does not touch the open project, its history, its session, the saved marker or imported-preset metadata. Tests assert all of these are unchanged after success, Stop and quota failure.
- **Atomic save:** choosing a free name and inserting the preset with its summary happen in one read-write transaction, so existing presets are never overwritten, even from another tab. A sound counts as saved only when the transaction completes. Stop immediately prevents any further work and tries to abort, then **waits for the transaction's real outcome and reports that**: a transaction already committing may still complete, and is then reported as saved. Tests cover Stop during preparation, an active transaction, committing (both outcomes) and after completion.
- Stop, page hidden, leaving, disconnect or capture failure at any transition sends no further messages, attempts note-off once per owned note, keeps completed presets, and reports the rest. A storage failure stops the run the same way.
- At most one sound's audio is held at a time (asserted).
- A sound whose notes are all silent is skipped and the run goes on; a genuine interruption stops it. Both are tested. Tests reopen and export every saved preset and check roots and audio, and that successive presets contain different, intended sounds.

### Z: integration
- G-wave and G-ci green on the final SHA.
- **G-instruments**, on that SHA, in real Chrome. A case passes when it has: every expected take or pad; correct roots or pads; for pitched multisamples, measured pitch within 35 cents of the reference recorded beforehand for that patch (absolute frequency, including any known transposition), and the exported root matching that sound; for drums, each pad's exported audio matching a separate reference recording of the note sent for that pad; no clipped samples; the attack intact; each ending faded or carrying the tail warning; no residual sound at the start or the warning shown.
  - Required: Serum, Massive, Analog Lab V, Live Keys, one Drum Rack kit, one multi-sound run.
  - Mariana and Live Bass must also trigger the octave warning, and correcting it must fix the exported roots.
  - Pigments must end cleanly or show the right warnings.
  - A failure caused by the app is a repair. If a plugin or Live cannot be driven (licence prompt, dialog), the case is "unavailable" with its reason, and the run cannot be called complete for that outcome until another real instrument covers it.
- `docs/studio-next/OWNER-CHECK.md`: a short list of physical checks, only for what software cannot prove.
- Draft PR with node table, reviews and rungs, anything dropped, and open follow-ups.
