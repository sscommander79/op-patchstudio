# Studio next: task graph (v1)

Source of truth for this autonomous run. Owner: Steven. Lead: Claude (coordinates, integrates, verifies; does not write product code).
Started 2026-12-23. Method: `harness-lite`. Claude builds; Codex reviews cold. Live status is in `STATUS.md` next to this file.

## Goal

Deliver nine owner-approved changes on top of the landing candidate `57f0fe8`, without changing that candidate.
Branch `harness/studio-next`; draft PR on the fork `sscommander79/op-patchstudio`, stacked on `harness/studio-landing`.
**Done** = all nodes integrated or explicitly dropped with a reason, every gate green on one exact SHA, all reviews recorded, and software-instrument evidence captured. State is then "ready for owner check".
Nothing is merged in this run. Nothing goes upstream.

## The loop

Per node:
1. **Build**, test first: a failing test for the behaviour, then the change. Own worktree, own branch.
2. **Self-gate**: G-node.
3. **Cold review** by Codex on a packet. Findings are verified against the source by the lead.
4. **Fix** blockers and should-fixes in the same builder thread; return to 2.
5. **Exit** when a round has no blocker and no should-fix, or the round after a no-blocker round closes (its remaining should-fixes are logged).
6. **Integrate**: the lead merges the node branch into `harness/studio-next`, then runs G-wave.

Per wave: merge → G-wave → push → G-ci. A failure becomes a repair on the node that caused it. The next wave starts from the integrated result.

**Stop rules (no owner question; the run continues with the other nodes):**
- A blocker still open after two review rounds, or the same gate failing twice after fixes: get one independent diagnosis (route X-ASTRA-DIAG, advice only, no code). If the following fix fails too, drop the node: do not merge it, keep its branch, and record why. Nodes that depend on it are re-planned or dropped.
- Code that contradicts this plan: the builder reports. The lead decides and records the decision in `STATUS.md`.
- Only physical checks (OP-XY, iPhone, listening) go to the owner.

## Gates

- **G-node:** `npm run check` exits 0, plus the e2e specs the node adds or touches (Chromium, production build).
- **G-wave:** `npm run check`; full Chromium production e2e; the recording, stem-recording, storage-integration and dev-origin suites CI runs. 0 failed.
- **G-ci:** GitHub `Quality` on the pushed SHA, every job green. At most one rerun per job, only with a written infrastructure cause.
- **G-instruments (sampler lane):** the app in real Chrome drives real software instruments through IAC Bus 1 and Loopback Audio 2; exported files are measured.
- **Port lock:** Playwright uses fixed port 5187 with `reuseExistingServer: false`. Every Playwright run, by anyone, goes through `lockf -k "$HOME/.harness/opstudio-e2e.lock" <command>`.
- **Test integrity:** no test is deleted, skipped or weakened. A changed assertion is shown old/new in the review packet with its reason. Visual baselines change only for an intended difference, one by one.

## Rules for every node

- New user-facing text is plain language and follows the existing Carbon/Studio styles. New controls work at 390 px, by keyboard, and with a screen reader; targets are at least 44 px.
- Old sessions, library presets and archives keep loading. No stored-format change unless the node says so.
- No network use, no new runtime dependency, no absolute paths, no `console.log`, no `any`.
- Builders commit on their own branch, stage files by name, never push, and never add `output/`.

## Waves and nodes

Tier: Standard = one STANDARDS review. Gated = separate SPEC and STANDARDS reviews.

| Wave | ID | Node | Route | Tier |
|---|---|---|---|---|
| 1 | S1 | Smarter note endings | C-OPUS-JUDGE | Gated (sends MIDI) |
| 1 | X1 | Recording and replacing on an excluded zone | C-SONNET-BUILD | Standard |
| 1 | X2 | Library downloads during an export; missing bit-depth notes | C-SONNET-BUILD | Standard |
| 1 | F1 | Automatic loop finder | C-OPUS-JUDGE | Standard |
| 2 | S2 | Wrong-octave warning | C-OPUS-JUDGE | Gated |
| 2 | P1 | Background processing, plus announcements in the same dialogs | C-OPUS-JUDGE | Standard |
| 3 | F2 | Auto-sample drum kits | C-OPUS-JUDGE | Gated (sends MIDI) |
| 4 | F3 | Sample several sounds in one run | C-OPUS-JUDGE | Gated (sends MIDI, writes library data) |
| 5 | Z | Integration check, instrument evidence, owner check sheet, draft PR | lead | Gated |

The sampler lane S1 → S2 → F2 → F3 is sequential because those nodes share `autoSampler.ts`, `AutoSamplingPanel.tsx` and `RecordingModal.tsx`. Wave 1 nodes have disjoint product files.

### S1: smarter note endings
Files: `src/audio/recording/autoSampler.ts`, `captureSession.ts` and `captureCore.ts` if needed, `AutoSamplingPanel.tsx`, their tests.
- New option "Stop when the sound fades", on by default. After note-off, recording continues until the input stays below a fade threshold for a short continuous window, or until the maximum tail is reached. The existing Release tail value becomes that maximum. With the option off, timing behaves exactly as today.
- Before each note, the sampler waits until the input is quiet, up to a stated limit, so the previous note cannot bleed in. If it never gets quiet, the note is still recorded and carries a warning.
- The threshold must work with a steady noise floor (hardware) and with digital silence (plugins). A brief dip, such as tremolo or a delay gap shorter than the window, must not end a take.
- Two new take warnings: "tail still sounding when recording stopped" and "previous sound was still ringing at the start". They are advisory: the take stays selected. Silent and clipped takes keep today's behaviour.
- The 20 s per-take limit and the 256 MiB budget still hold. The pre-run estimate uses the maximum tail; when it refuses, the message names the setting to lower.
- Stop, disconnect, page hidden and errors at any new wait still send note-off exactly once and release the route.
- Saved routing preferences without the new field load with the default.
- Investigate the unexplained Pigments result: `pigments-decay` faded to silence in about 7 s, but in `pigments-long` the notes stayed near −20 dBFS for 4 s after note-off. Say whether the app contributes, with evidence.
- Unit tests with synthetic level traces: exponential decay, noise floor, tremolo, delay gap, never-fading drone, instant stop.

### S2: wrong-octave warning (after S1)
Files: `noteSuggestion.ts`, `AutoSamplingPanel.tsx`, `RecordingModal.tsx`, `NoteSuggestion.tsx`, tests.
- After an automatic take, the existing detector compares the heard note with the sent note. A confident difference of one or more semitones shows, on that take, what was sent and what was heard, with one action to use the heard note.
- When every take the detector is confident about differs by the same amount, one action corrects them all. Corrections never create duplicate roots or roots outside 0–127; a conflict is explained and nothing changes.
- Nothing is changed automatically. Low confidence, noise, chords and very short takes stay silent.
- Detector range: signals from 32.7 Hz to 2093 Hz resolve to the right octave, including harmonic-rich tones and a weak fundamental, or return no answer. A wrong octave is a failure; no answer is acceptable.

### X1: recording and replacing on an excluded zone
Files: `MultisampleTool.tsx`, `recordingApplication.ts` and the replacement path it uses, tests.
- Recording onto an excluded zone that shares its root with an included one succeeds and changes only the zone the user chose, or explains up front why it cannot. The false "replacement target changed" error is gone.
- "Choose replacement multisample" on an excluded zone replaces that zone and never adds one.
- The zone's excluded state survives. Undo restores the previous audio in one step. Genuine changes to the target are still detected.

### X2: library downloads and bit-depth notes
Files: `LibraryPage.tsx`, `deviceExportPreflight.ts`, `libraryBatchExport.ts` if needed, tests.
- A single download requested while another export runs gives immediate visible and announced feedback, then runs when the first finishes, or can be cancelled. No click is silently ignored; no double download.
- An export's cleanup never clears a newer export's controller or status.
- Integer WAV sources above 24 bits exported at a lower depth show a note naming the source depth, including 25–31 valid bits. Exactly 32 keeps today's wording. Legacy 24-in-32 records do not get a false 32-bit note if the stored header proves 24 valid bits.

### F1: automatic loop finder
Files: new `src/utils/loopFinder.ts`, `WaveformZoomModal.tsx`, `loopEditing.ts` only if needed, tests.
- In the waveform editor, "Find loop" proposes up to three loops for the selected multisample zone, best first. Choosing one moves the loop markers as a draft; the existing preview plays it; Apply and Cancel behave as today, and Undo is one step.
- Candidates match level, slope and waveform shape at the join, prefer the sustained part over the attack, stay inside the in/out range, and respect a minimum length.
- Deterministic. Sounds without a usable loop (drum hit, noise burst, fast decay) say so and change nothing.
- Tests: steady tone, detuned pair, vibrato pad, decaying note, drum hit, silence, stereo with different channels, very short buffer. For periodic fixtures the join error is asserted against a numeric bound.
- Analysis of a 20 s stereo sample keeps the page responsive and can be cancelled.

### P1: background processing and announcements
Files: `audioCleanup.ts`, `fitToSize.ts`, `nativeAudioDecoder.ts`, `ProcessingDialog.tsx`, `FitToSize.tsx`, a new worker and its client, `vite.config.ts` only if needed, tests.
- Heavy sample loops in cleanup, Fit to size and PCM decoding run off the main thread. Output is bit-identical to today's for every existing fixture.
- Progress is shown and Cancel works. A cancelled or failed job changes nothing. If the project changes during a job, the result is not applied to the changed samples, and the user is told.
- If a worker cannot start, the same work runs on the main thread, with the same result.
- Peak extra memory is no higher than today's within a small constant, by design (transfer, not copy, where the source is not needed again), and is documented.
- Measured in production Chromium on a large generated project: the longest main-thread task before and after is reported. Target: under 250 ms during cleanup. If platform copying prevents that, report the measured limit rather than hiding it.
- The worker is in the PWA precache and works offline.
- Announcements: "Apply without Undo" is described by its warning text; the fit status is one always-mounted status region outside any `aria-busy` ancestor.

### F2: auto-sample drum kits (after S2)
Files: sampler lane files, the drum recording entry point, tests.
- "Record notes automatically" is available for the drum instrument: first note (default 36), number of pads (1–24), consecutive notes. The mapping from played note to pad is shown before recording.
- Takes land in the review tray labelled with their target pad. Applying puts each on its pad through the existing drum apply path and is one Undo step. Occupied pads are never overwritten without the existing explicit choice.
- Silent pads (empty rack slots) do not stop the run; they are reported and left unselected.
- Pitch warnings are off for drums. Manual drum recording and multisample auto-sampling are unchanged.

### F3: sample several sounds in one run (after F2)
Files: sampler lane files, `libraryUtils.ts` if needed, a new run controller, tests.
- The user lists 2–16 sounds, each with a name, and picks how the sound changes: send a MIDI program change (1–128 shown, 0–127 sent, optional bank select), or pause so the user can change it by hand and continue.
- For each sound the current note range is recorded, checked, and saved as one library preset, then its audio is released. The open project is never changed.
- Names never overwrite an existing library preset; collisions get a clear distinct name, shown to the user.
- A sound with a silent, clipped or missing take is saved only if it still has usable takes, and is marked in the final summary. A storage failure stops the run, keeps earlier saved presets, and says which were not saved.
- Stop at any point keeps completed sounds and discards the unfinished one. Leaving the page behaves like Stop.
- Memory: at most one sound's audio is held at a time (asserted).

### Z: integration
- The integrated SHA passes every gate.
- Instrument evidence on that SHA: Serum, Massive, Analog Lab V, Pigments, Mariana, Live Keys, Live Bass; one Live Drum Rack kit; one multi-sound run. Results are reported as measured, including failures.
- `docs/studio-next/OWNER-CHECK.md`: a short physical check list for only what software cannot prove.
- Draft PR with node table, reviews and rungs, dropped nodes, and open follow-ups.
