# Studio landing — task graph (v6)

Single source of truth for the autonomous landing run. Owner: Steven. Lead: Claude (coordinates only, does not edit product code).
Started 2026-12-07. Method: `harness-lite` v5 (Codex builds, cold Claude review; plans reviewed by Codex).
v2 revised v1 after plan review round 1 (SPEC 1 blocker/4 should-fix; STANDARDS 6 blockers/1 should-fix).
v3 revised v2 after round 2 (SPEC 2 blockers/2 should-fix; STANDARDS 3 blockers/4 should-fix).
v4 revised v3 after cycle 2 round 1, which the owner started (SPEC 1 blocker/1 should-fix; STANDARDS 1 blocker/4 should-fix).
v5 revised v4 after cycle 2 round 2 (no blockers; SPEC 2 should-fix, STANDARDS 2 should-fix).
v6 revises v5 after cycle 2 round 3 (no blockers; SPEC 1 should-fix, STANDARDS 3 should-fix).

## Goal

Land the Studio work (auto-sampler, slicer, pitch detection, undo/redo, export preflight, durable autosave,
accessible dialogs, theme system, CI) into `main` on the fork `sscommander79/op-patchstudio`, with:
every CI job green, OP-XY-project overlap removed, the open correctness bugs fixed, the missing features
added, and a device test sheet ready for the owner. Nothing goes to any upstream repository.
"Done" for the autonomous run = N9 PR open, G-ci green on the landing candidate, all reviews recorded → state **awaiting device**.
Merge happens only after the owner's device check on that exact candidate SHA.

## Settled decisions (owner deferred to lead, 2026-12-07)

- Base: `428eefe` (`codex/drum-foundation`) = Studio upgrade + approved drum design. Branch `harness/studio-landing`.
- `0566700` disposition, per part:
  - **Omit** (native macOS host only; every piece talks to `window.webkit.messageHandlers.instrumentStudio` or `hasNativeInstrumentHost()`): `desktop-instrument/**`, `proof-fixtures/**` (Serum WAVs), `src/components/multisample/InstrumentJourney.*`, `src/utils/nativeInstrument.ts`, `src/utils/instrumentPlan.*`, the `COMMIT_INSTRUMENT_CAPTURE` action, the `multisample/instrument` route and the `softwareInstrument` props in `StudioShell`/`MainTabs`/`App`.
  - **Retain** (browser-side accuracy fix): the `src/utils/automaticNoteSplit.ts` pitch change (analyse at the source rate to avoid octave-below errors) and its test additions → node N3b.
- Excluded branches: `origin/claude/lemonsqueezy-payment-integration-*`, `origin/feat-companion-app-integration`.
- Remove from product: NINA Devices workspace. **Retain** shared MIDI infrastructure: `src/midi/routeLease.ts` and `src/midi/browserSession.ts` (used by auto-sampling and stem capture).
- Archive tags created locally before any change: `archive/{serum-reviewed,drum-foundation,studio-upgrade,main-pre-landing}-2026-12-07`. They are pushed to the fork (N0b) before any deletion.
- No owner-supplied device presets: golden tests use existing templates, generated signals and synthetic corruptions (stated limitation).
- All nodes run **sequentially** on one branch (no parallel worktrees), so every node starts from the integrated result of all earlier nodes.
- Commits stay separate per concern (formatter config, mechanical format, deletions, each logic node). The landing PR is merged with a merge commit, never squashed.

## Gates

- **G-local:** `npm run check` (typecheck + lint + unit + build + PWA verify) exits 0.
- **G-e2e:** `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium` — 0 failed, 0 flaky.
- **G-ci:** GitHub `Quality` workflow on the landing PR — every job green (Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari, macOS visual, storage, recording, dev-origin).
  CI flake policy: Playwright's fail-on-flaky stays on. At most one rerun of a failed job, and only with a written infrastructure-failure triage note naming the cause. Never rerun until green.
- **G-node:** every node from N1 onward runs G-local + G-e2e on the integrated branch **after** its commits, and its cold review covers that integrated diff.
  Exception: N2 (it runs before N1 repairs the baseline e2e failures) must be G-local green and must reproduce the recorded baseline e2e outcomes exactly (same tests fail, same tests pass). It is not required to be e2e-green.
- **Test integrity (every node):** no test may be deleted, skipped, or weakened (fewer or less specific assertions, broader locators, longer timeouts used to hide failure). A listed reason does not authorise weakening; any change to an existing assertion must be shown in the review packet with old and new side by side and approved by the reviewer.
  Deletion exception (the only one): a test may be deleted when its sole subject is either code this plan removes (N3's Devices workspace) or a capability N1 classifies as an **intentional removal** with recorded evidence. Each such test is listed with the removed code or capability it covered and the evidence, and the reviewer approves the list. In a test that also covers surviving behaviour, only the assertions about the removed subject may go; every surviving-behaviour assertion is kept.
- **Candidate binding:** final G-ci and the owner's device check apply to one exact SHA. Any later commit invalidates both.
- **Early CI and repair path:**
  - The branch is pushed to the fork after every node, so the push-triggered `Quality` workflow runs on each node's integrated result.
  - **N1 owns every baseline CI failure** (e2e and visual, on every profile). N1 is not done until the full `Quality` workflow is green on its SHA; N3 does not start before that. Failures are recorded per profile/test, and an assertion that never ran because of an earlier failure counts as unresolved, never as baseline.
  - From N3 on, the reference is the last fully green SHA. **Every** `Quality` failure on a later push gets a repair node `R-<node>`, owned by the node whose diff touches the failing code; a failure spanning several nodes is owned by the earliest of them. A repair is scoped to that node's files, built on the same route, reviewed at the node's tier on the integrated diff, and followed by G-node and a fresh push. Every node built after it re-runs G-node.
  - A node may hand over to the next while its CI runs; any failure found later, including at N9, follows the same path.
  - Gate-failure and review-round counters belong to the originating node and carry across its whole repair chain; a repair never resets them. The stop conditions apply to that combined count.

## Baseline at 428eefe (2026-12-07)

Local: typecheck PASS · lint PASS · unit 1307/1307 PASS (125 files) · build + PWA verify PASS. Chromium e2e result is recorded in `STATUS.md`.
Remote CI at 428eefe: all six Quality jobs FAIL — e2e locators target pre-redesign drum UI; macOS visual baselines stale.

## Nodes (run in this order)

| ID | Node | Route | Tier |
|---|---|---|---|
| N0 | Baseline, archive tags, worktree | lead | — (done) |
| N0b | Publish archive tags to the fork; verify | lead | Gated (external side effect) |
| N2 | Format minified sources and tests | X-SOL-BUILD | Standard |
| N1 | Reconcile e2e + visual baselines with the approved drum redesign | X-SOL-BUILD | Standard |
| N3 | Remove NINA Devices workspace + OP-XY handoff notes | X-SOL-BUILD | Gated (deletion) |
| N3b | Retain `automaticNoteSplit` accuracy fix from `0566700` | X-SOL-BUILD | Standard |
| N4 | Move `docs/verification` out of the tree | X-SOL-BUILD | Gated (deletion) |
| N5 | Export correctness | X-SOL-BUILD | Gated |
| N6 | UI correctness | X-SOL-BUILD | Standard |
| N7a | Visual features | X-SOL-BUILD | Standard |
| N7b | Processing features: batch cleanup + fit to size | X-SOL-BUILD | Gated |
| N7c | Existing-preset checker | X-SOL-BUILD | Gated (untrusted input) |
| N8 | Owner device test sheet | lead | Standard |
| N9 | Land | lead | Gated |

### Acceptance per node

**N0b** — `git push origin` of the four `archive/*-2026-12-07` tags; `git ls-remote --tags origin` lists each with the expected commit; a fresh clone in a temp directory can `git checkout` each tag. Record tag → commit in `STATUS.md`.

**N2** — Two commits: (1) Prettier added as a pinned devDependency with config, `format` and `format:check` scripts, no source changes; (2) mechanical formatting of `src/**` and `tests/**` only.
Proof: (a) before formatting, build the base twice and confirm the compared artifact set is identical run-to-run; the compared set is every file under `dist/` except `*.map` and nothing else. Build identity (commit SHA, build time) is pinned to the same values for every compared build via env or config. If a field cannot be pinned, only that exact field is normalised (a documented pattern replacing the verified identity bytes with a fixed placeholder), and every remaining byte of every artifact is compared, together with the full list of artifact paths. There are no whole-file exclusions other than `*.map`, and the normalisation rule is shown to the reviewer; (b) after formatting, the compared set is byte-identical to the base build; (c) `prettier --check` passes and Prettier's AST-equivalence check (`--debug-check`) passes on every formatted file, covering tests as well as sources; (d) unit + e2e pass/fail lists are identical to baseline (test names and outcomes).

**N1** — G-e2e green, and for **every** spec that failed at baseline, a row in the node report: test name · baseline failure · classification · evidence.
- **Obsolete expectation:** the approved redesign `cab49ea` intentionally removed or renamed the UI. Evidence: the `cab49ea` hunk. The test is updated to assert the **same user-visible outcome** through the new UI; the original behavioural assertion is preserved.
- **Lost functionality:** a capability that worked at `2fd3129` is unreachable anywhere in the redesigned UI, and there is no evidence of intent to remove it (no `cab49ea` commit text, design doc or removed-feature note). A minimal entry point is restored within the redesign's visual language, limited to reaching the existing capability (no new features).
- **Intentional removal:** a capability that `cab49ea` removed with recorded intent (commit text, design doc or note). It stays removed. Its tests are handled by the deletion exception in Gates (deleted only if their sole subject is that capability; otherwise only the removed-capability assertions go and the rest are updated). Each case is documented in the node report and listed for the owner.
- Locators stay role/name based and no broader than before. No timeout increases.
- Visual baselines: only snapshots that differ because of `cab49ea` are refreshed, one by one (no blanket update). Each refreshed image is listed with old/new paths and a one-line description of the expected difference, and is part of the owner device sheet for a visual check.

**N3** — Before deleting: a consumer audit (grep across `src/`, `tests/`, `scripts/`, `.github/`, configs, docs) for every file to be removed, recorded in the report. Removed: `src/components/devices/**`, `src/midi/{ninaProfile,ccProfile,deviceSetup}.ts` and their tests, the Devices nav button and lazy import in `StudioShell`, Devices e2e specs, NINA plans/docs, `.planning/OPXY-HANDOFF-2026-10-02.md`.
Retained and still passing: `routeLease.ts`, `browserSession.ts`, auto-sampling and stem-capture unit + e2e tests. G-node green.

**N3b** — Port only the `0566700` changes to these two files: `src/utils/automaticNoteSplit.ts` and `src/utils/automaticNoteSplit.test.ts`. No other file. Tests include a high note (≥ C6) that previously resolved an octave low. G-node green.

**N4** — Precondition: N0b verified. Consumer audit as in N3. Any file under `docs/verification` read by a test, script, CI step or the app is relocated to `tests/fixtures/` (with its reference updated), never deleted. Then the folder is replaced by `docs/verification/README.md` listing: archive tag name, its commit, the remote it lives on, and an inventory of every removed path. G-node green.

**N5** (test-first: each item lands with a failing test first, then the fix)
- **(a) Root-note invariant.** One central validator defines the invariant: every included multisample zone has a unique root note, and generated ranges satisfy `lokey ≤ hikey` with no overlaps. It runs on every path that mutates or loads zones: import, explicit drop/override, `UPDATE_MULTISAMPLE_FILE`, file replacement, undo/redo replay, session restore, library preset load, project-archive import, and export.
  - Explicit drop onto an occupied key offers replace / nearest free key / cancel; nothing is ever dropped silently.
  - Legacy data (sessions, library presets, archives saved before this change) that violates the invariant loads non-destructively: conflicting zones are flagged in the UI and export is blocked with a clear message until the user resolves them. No silent rewrite of stored data.
  - Tests: each mutation path, cancellation, history replay, and persistence round-trip (save → reload) with a legacy duplicate fixture.
- **(b) 32-bit float sources.** "Original" bit depth with a float source exports **24-bit PCM**, converting each sample (per channel) in this order:
  1. Non-finite values (NaN, +Inf, −Inf) become 0 and are counted as *sanitised samples*.
  2. The value is clamped to [−1, 1]; each clamped sample is counted as a *clipped sample*.
  3. Scaling: negative values are multiplied by 8,388,608 and positive values by 8,388,607.
  4. Rounding: to nearest, with halves rounded away from zero.
  5. The result is saturated to [−8,388,608, 8,388,607].
  - Quantiser unit tests (exact double-precision inputs to the conversion function): +1.0 → 8,388,607; −1.0 → −8,388,608; 1.5 → 8,388,607 (1 clipped); +Inf → 0 (1 sanitised); −Inf → 0 (1 sanitised); NaN → 0; 0.5/8,388,607 → 1; −0.5/8,388,608 → −1.
  - File-level tests (float32 WAV in, 24-bit WAV out): expected integers are computed from the float32 values as decoded, since float32 cannot represent every midpoint exactly. Use float32-representable values on either side of a positive midpoint rather than the midpoint itself. A persistent warning appears in export preflight on every export that converts float to PCM (not a dismissible toast). The existing throw-expecting test is replaced with positive and boundary tests: ±1.0, values > 1.0 (clipped and counted), NaN.
- **(c) Native sample rate.** Supported import formats: WAV PCM 8/16/24, WAV float32, AIFF, AIFC. The authoritative source rate is the parsed file header. Decoding must yield audio at the header rate (for example via an `OfflineAudioContext` created at that rate, or the app's own PCM parser). If a browser cannot, the import reports it instead of silently resampling.
  - The app's AudioContext comes from an injectable factory. Tests configure it to 48 kHz and assert `context.sampleRate === 48000` before importing. Real browser decoding is kept in e2e; unit tests use an adapter at the decoder function boundary (input: file bytes plus parsed header; output: channel data at the header rate). Production behaviour when native-rate decoding is impossible (the context or OfflineAudioContext at the header rate cannot be created, or the decoded rate differs from the header rate): the import shows an explicit message and offers a resampled import with a persistent notice; it never resamples silently. That failure path is tested deterministically in unit tests through injected context/decoder failures, not by guessing a rate some engine rejects.
  - CI prerequisite: creating a 48 kHz AudioContext must succeed on every CI browser profile. If a profile cannot, that is a stop condition to report, never a silent skip.
  - Fallback contract: each sample records two separate rates, the original file rate (from the header) and the decoded-buffer rate. For a sample imported through the resampled fallback, "Keep original" is disabled with an explanation, and export uses an explicit target rate. The test accepts a fallback import, exports it, and asserts the frame count, the declared rate, duration and pitch (within ±0.5%), and that the notice is still shown at export and after session reload.
  - Tests: a generated 44.1 kHz, 1 s, 440 Hz sine imported with the 48 kHz context; with "Keep original" the exported file has 44,100 frames at 44,100 Hz, its pitch is within ±0.5% (zero-crossing count), and 16-bit identity export matches the source within 1 LSB. Runs in unit tests and in the e2e suite on all CI browser profiles.
- **(d)** ESLint `no-console` (allow `warn`, `error`); stray `console.log` removed.

**N6** — (a) AppContext provider value memoised with complete dependencies, including any state or callbacks added by N5. A test proves consumers do not re-render on unrelated dispatches and do see every N5 value update. (b) Drum keyboard: `touch-action` set on the swipe/pad area and `pointercancel` handled. Keyboard pin uses CSS `position: sticky` or an `IntersectionObserver`, not a window scroll listener with `position: fixed`. Covered by unit tests plus a Mobile Chrome/Mobile Safari e2e test that scrolls and checks the pinned keyboard stays visible and usable. G-node green.

**N7a**
- **Zone map:** bars are computed from the same function export uses to generate key ranges (one source of truth). A test asserts the bars equal the generated `lokey`/`hikey` for fixtures with gaps, adjacent zones and an N5 conflict (shown as a conflict, not hidden).
- **Stereo waveforms:** the inline waveforms draw both channels. The test fixture has different left and right content (for example left sine, right silence), and the test asserts the rendered peaks differ per channel.
- **Peak cache:** a peak summary is computed once per audio buffer. Tests prove it is invalidated when the audio changes (trim, processing, undo). G-node green.

**N7b**
- **Batch cleanup** on selected samples:
  - **Trim silence:** threshold in dBFS (default −60), keeping a configurable pre-roll (default 5 ms).
  - **Fade in/out:** in ms, linear or equal-power.
  - **DC offset removal:** after processing, the mean of each channel has |mean| < 1e-4.
  - Numeric unit tests on generated signals for each operation.
  - Non-destructive: the original audio is retained. Undo restores audio that is **sample-identical** to the pre-operation buffer. The processed state and the ability to undo survive session reload within the existing history policy (tested).
- **Fit to size:**
  - Budget: the same device budget and unit (bytes of exported audio payload) that export preflight uses, measured from the bytes the real export path produces, not from estimates of decoded audio.
  - The feature proposes a per-sample plan (sample rate 44.1/22.05/11.025 kHz, mono, bit depth). Applying it is a single undoable step.
  - Test: generate the export after applying; the measured payload is ≤ budget.
  - Impossible fit: an explicit "cannot fit" result stating the shortfall in bytes, with no changes applied (tested).
- Processed and fitted exports are part of the owner device sheet. G-node green.

**N7c** — The checker opens an existing OP-XY preset folder or `.zip` and reports problems.
- **Metadata only:** the checker never decodes audio. It reads WAV/AIFF headers only, and rejects headers that claim more than 2 channels, a sample rate above 192 kHz, or a data size larger than the bytes present, before any allocation is sized from them. Hostile-header fixtures are tested.
- **Untrusted-input bounds:** at most 512 entries and 256 MB total uncompressed size, enforced on the bytes actually streamed (not declared sizes). Malformed zips and JSON give a clean error, never a crash. Each bound is tested, including entries whose declared size understates the real size.
- **Canonical paths:** entry paths are canonicalised (`\` → `/`, Unicode NFC, case-folded for collision checks). Paths that are absolute, contain `..`, or are symlinks are rejected. Duplicate or colliding entries (for example two `patch.json`, or `Kick.wav` and `kick.wav`) are an error, never first-wins or last-wins. Every sample path referenced in `patch.json` is resolved against that canonical namespace, and traversal there is reported as a problem.
- **Rule source:** "unsupported" and "rejected" mean the constraints this app's own export enforces (sample rates, bit depths, region limits, filename sanitisation in the export path), cited by function in the report. Anything outside those rules but not known to be invalid is a *warning: unverified on device*, never an error.
- **Problem classes, each with one fixture** (generated from existing templates plus a synthetic corruption):
  - missing `patch.json`
  - invalid JSON
  - unknown preset type
  - a region referencing a missing sample file
  - audio files not referenced by any region
  - `lokey > hikey`
  - overlapping or duplicate key ranges
  - `framecount` not matching the audio file
  - in/out/loop points out of bounds
  - unsupported sample rate or bit depth
  - more than 24 regions
  - filenames the device rejects
- A valid template preset reports zero problems. Read-only: the checker never modifies the user's files. G-node green.

**N8** — One page in `docs/landing/OWNER-DEVICE-TEST.md`. The file does not contain the candidate SHA (that would need another commit); the binding of sheet to candidate SHA is published in the landing PR description. It covers:
- OP-XY playback of a drum export and a multisample export (including pad positions and key ranges)
- the native-rate fidelity check (a 44.1 kHz file played against the original)
- a float-source export
- a processed and a fitted export
- the auto-sampler with a real synth
- a visual look at the N1 refreshed baselines

**N9** — Push `harness/studio-landing`; open a PR to `main` on the fork, listing each node with its commits, its review manifest hash bound to the reviewed base/head SHAs, axes and rung. The PR also includes a **coverage map** from fork `main` to the candidate: node changes reviewed in this run, and inherited `main..428eefe` changes with the evidence they carry (prior CI runs and review records), explicitly marked *inherited — not re-reviewed by this run*. G-ci green on the candidate SHA. Leave PRs #1 and #2 open with a comment pointing to the landing PR (the owner decides on closing them). State becomes **awaiting device**. Merge (merge commit) only after the owner reports the device sheet passed on that SHA.
  - Merge-target binding: the PR records the target fork `main` SHA (currently `b669b7c`, an ancestor of the base) next to the candidate SHA. The merge is built locally as a merge commit of the recorded `main` SHA and the candidate SHA. Before pushing, `git rev-parse <merge>^{tree}` must equal `git rev-parse <candidate>^{tree}`. It is published with an atomic compare-and-swap: `git push --force-with-lease=refs/heads/main:<recorded main SHA> origin <merge SHA>:refs/heads/main`. This is a fast-forward, and the lease makes the push fail if `main` moved. After the push, the remote `main` must equal `<merge SHA>`.
  - If the tree check or the lease fails: integrate the new `main` into the landing branch as a new candidate, refresh the coverage map, and repeat G-ci and the owner's device check on the new candidate SHA.
  - After merging, the `Quality` workflow on fork `main` must be green. Landing is complete only then.

## Stop conditions (report to owner instead of improvising)

- A gate fails twice on the same node after a fix attempt.
- A BLOCKER stays open after two review rounds.
- A node needs files outside its scope, or live code contradicts this graph.
- Anything that needs the physical OP-XY, a MIDI synth, or owner-supplied files → mark "awaiting device", continue other nodes.

## Status

Live node status, commits, review rungs and gate results: `STATUS.md` (not part of this reviewed plan).
