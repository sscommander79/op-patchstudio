# Studio landing — status

Plan: `GRAPH.md`. Updated by the lead as nodes complete.

| ID | State | Commit | Review (rung) | Notes |
|---|---|---|---|---|
| N0 | done | 428eefe | — | worktree `harness/studio-landing`; archive tags created |
| N0b | done | tags on origin | n/a — no artifact; verified mechanically | `git ls-remote` + fresh-clone checkout: serum-reviewed→93efd54, drum-foundation→428eefe, studio-upgrade→2fd3129, main-pre-landing→b669b7c |
| N1 | **done, awaiting owner** | 1afb426..8016654 (final code 8016654; baselines 6408790, ad5e8d4) | STANDARDS r1 1B/5S → r2 0B/2S → r3 0B/3S → r4 0B/1S (final manifest 2875b610…), rung 1 claude-opus-5-5 | push/PR Quality green; owner device check + sign-off on 10 recorded assertion deletions pending; follow-ups below |
| N2 | **done** | a7d157a, 9f9dea1 + repairs 543a88c, 4641f06, 50e477d | format: STANDARDS r1 0B/4S (manifest f4fb2e3e…); repairs: SPEC+STD r1–r3, all 0B (final manifest 0ef0c3ad…), rung 1 claude-opus-5-5 | gate (b) amended by owner (below); stale-worker dev-origin e2e is pre-existing → N1 |
| N3 | **done** | aa8e348..5d16e19, e98e4c4 (baselines); repairs e8e10ac..e6ad3a3, 019f9b2..b742b53 | SPEC r1 1B/3S, STD r1 0B/3S → r2 SPEC 0B/5S, STD 0B/2S → r3 (final) SPEC 0B/0S/5N, STD 0B/0S/4N (final manifest 2cd22509…), rung 1 claude-opus-5-5 | Quality CI green at 7cd2927 (run 48250481572); owner follow-ups below |
| N3b | **void (nothing to port)** | 37d4fc4 (worker stop report only) | n/a: no product change | lead decision below |
| N4 | **done** | ff37cf8..96086ec; repairs 4e55efd..462c0d8, 1a3e1be..b5d40bd | SPEC r1 0B/3S/1N, STD r1 0B/2S/6N → r2 SPEC 0B/0S/6N, STD 0B/1S/4N → r3 (final) SPEC 0B/0S/2N, STD 0B/1S/3N (final manifest f15e421e…), rung 1 claude-opus-5-5 | Quality CI green on b5d40bd (run 48263033522, attempt 2 after one authorised macos-visual rerun) |
| N5bd | **done** | 88fb5e7..31a46b1 (final code 31a46b1; build 88fb5e7..c56b384, r1 fixes 09d4464..a3eef2d, r2 fixes 13fce2e..6573190, r3 fixes 955dc47, 31a46b1) | SPEC r1 1B/2S/5N, STD r1 1B/4S/4N → r2 SPEC 0B/1S/6N, STD 0B/5S/10N → r3 SPEC 0B/2S/3N, STD 0B/3S/3N → r4 delta (final) SPEC 0B/1S/3N, STD 0B/1S/6N (final manifest f1eb5d09…), rung 1 claude-opus-5-5 | CI on 31a46b1 (run 48391722348): quality-and-chromium (1,394 units; Chromium 282 passed / 6 skipped) and webkit, Mobile Chrome, Mobile Safari green; firefox 1 flaky (rerun authorised below); macos-visual capacity → owner list |
| N5a | **done** | 8a775a5..17c2ad3 (build 8a775a5..94b89a8; r1 fixes 94ca4ad..ca25dc5; drum regression 8670189→129c287; WebKit seed 17c2ad3) | SPEC r1 0B/3S/6N, STD r1 0B/6S/8N → r2 (final) SPEC 0B/0S/4N, STD 0B/1S/9N (final manifest 31660840…), rung 1 claude-opus-5-5 | CI on 17c2ad3 (run 48416365648): quality-and-chromium (1,484 units; Chromium 286 passed), firefox, webkit, Mobile Safari green; Mobile Chrome 1 flaky (rerun authorised below); macos-visual capacity |
| N5c | **done** | 75c443f..c0ce99d (build 75c443f..0d8a22a; r1 fixes 1b70999..994aa4f; r2 fixes c40da32..c776f71; r3 fixes c899560..c0ce99d) | SPEC r1 0B/2S/5N, STD r1 0B/4S/9N → r2 SPEC 1B/2S/3N, STD 1B/3S/6N → r3 (delta) SPEC 0B/2S/3N, STD 0B/2S/9N → r4 (delta, final) SPEC 0B/0S/4N, STD 0B/0S/2N (final manifest f0980eaa…), rung 1 claude-opus-5-5 | CI on c0ce99d (run 48452682647): quality-and-chromium, firefox, webkit, Mobile Safari green; **macos-visual green** (first hosted pass since ca25dc5); Mobile Chrome 1 flaky in an N5a-owned test → R-N5a below |
| R-N5a | **done** | cf25224..b4baffc (26 commits; final code 373bd9b, report b4baffc; baselines a2693df) | cycle 1: r1 SPEC 0B/3S/4N, STD 0B/1S/5N → r2 SPEC 1B, STD 1B → r3 SPEC 1B/2S/3N, STD 0B/3S/9N → owner started cycle 2: r1 SPEC 0B/3S/4N, STD 0B/3S/5N → r2 (final) SPEC 0B/2S/5N, STD 0B/1S/6N → owner authorised cycle 3: r1 SPEC 0B/0S/9N, STD 0B/1S/9N (final manifest c6ee0f4b…), rung 1 claude-opus-5-5 | Root cause: save-status text change reflowed the flex-wrap toolbar between pointerdown and pointerup on Undo. CI on b4baffc (run 48709632412) green on attempt 1, every job incl. self-hosted macos-visual. Closeout below |
| RCI | **done, owner review pending** | 9f43d6c (workflow), 8f168d8, 194a88a (report) | security-related; Claude in contribution set → owner review (SPEC + STANDARDS) pending | Self-hosted macOS ARM64 runner `opps-visual-mac` for `macos-visual`; 12/12 visual tests on it; see RCI notes below |
| N6 | **done** | 9203e5e..3f23724 (build 9203e5e..180c182; r1 fixes 39853c0..23d0fe3; r2 fixes 7b8d9fe..3f23724) | STANDARDS r1 0B/4S/6N → r2 0B/2S/9N → r3 (delta, final) 0B/1S/7N (final manifest e8a7cd1c…), rung 1 claude-opus-5-5 | CI on 3f23724 (run 48727898246) green on attempt 1, every job incl. macos-visual; notes below |
| N7a | **done** | b77f2a5..65d8e1f (build b77f2a5..ec10280; r1 fixes 7b495fa..65d8e1f) | STANDARDS r1 1B/2S/5N → r2 (final) 0B/0S/4N (final manifest d982054f…), rung 1 claude-opus-5-5 | CI on 65d8e1f (run 48741913388) green on attempt 1, every job incl. macos-visual; notes below |
| N7b | **done** | cf270fd..631e57a (build cf270fd..8b2dcf3; r1 fixes 3795498..2aae22d; r2 fixes 3c9a8e9..631e57a) | SPEC r1 0B/2S/3N, STD r1 0B/4S/8N → r2 SPEC 0B/2S/3N, STD 0B/3S/5N → r3 (delta, final) SPEC 0B/0S/3N, STD 0B/2S/5N (final manifest 40048656…), rung 1 claude-opus-5-5 | CI on 631e57a (run 48914325364) green on attempt 1, every job incl. macos-visual; owner scope amendment above; notes below |
| N7c | **done** | 1cc3164..70a43ec (build 1cc3164..3212375; r1 fixes 040567d..70a43ec; final app code 9c2388a) | security-related → C-OPUS48-SECREVIEW: SPEC r1 0B/2S/2N, STD r1 0B/0S/3N → r2 (final) SPEC 0B/0S/0N, STD 0B/0S/3N (final manifest 93a1f3d7…), rung 1 claude-opus-4-8 | CI on 70a43ec (run 48925183652) green on attempt 1, every job incl. macos-visual; notes below |
| N8 | **done** | 7b0d5dc, 11a2296, 50e5723 | Claude-built doc → X-ASTRA-REVIEW: STANDARDS r1 0B/8S/1N → r2 0B/3S/1N → r3 (delta, final) 0B/1S/0N (final manifest 3252c268…), rung 1 codex gpt-6-astra | docs-only; sheet `docs/landing/OWNER-DEVICE-TEST.md`; notes below |
| N9 prep | **done** | 73c0830, ed96b3b | codex-built → C-OPUS-REVIEW: STANDARDS r1 0B/4S/5N → r2 (final) 0B/0S/2N (final manifest 0c9ca19c…), rung 1 claude-opus-5-5 | 28 R-N5a evidence files pruned (in history at 11a2296); local paths redacted at the tip only |
| N9 fix | **done** | f9bcd22..954d6be (build f9bcd22..e2ed28f incl. diagnosis-led select focus fix; r1 fixes e913da8..954d6be) | codex-built → C-OPUS-REVIEW: STANDARDS r1 0B/4S/7N → r2 (final) 0B/3S/3N (final manifest 5169ddf0…), rung 1 claude-opus-5-5; diagnosis X-ASTRA-DIAG | settings panels reflow at ≤480px; inset focus rings; 44px targets; new `tests/e2e/settings-clipping.spec.ts`; notes below |
| N9 | **awaiting device** | candidate = the commit that last updates this row (named in the landing PR) | n/a (PR assembly) | landing PR #3 on the fork; merge only after the owner passes `OWNER-DEVICE-TEST.md` (with the errata below) on the candidate |
| plan | **approved** | GRAPH v6 sha256 6b547867… | cycle 1: v1 r1 SPEC 1B/4S, STD 6B/1S; v2 r2 SPEC 2B/2S, STD 3B/4S → owner started cycle 2. Cycle 2: v3 r1 SPEC 1B/1S, STD 1B/4S; v4 r2 0B (2S+2S); v5 r3 0B (1S+3S); **v6 r4 SPEC 0/0/0, STD 0B/1S** (rung 1, codex gpt-6-astra) | final manifest 16f09b29… |

## Baseline chromium e2e at 428eefe (2026-12-07, local, PLAYWRIGHT_PRODUCTION=1, line reporter)
178 failed · 96 passed · 6 skipped (280 total, 25.1 min). Failed list: `baseline-e2e-428eefe-failed.txt`.
Largest failing specs: exhaustive-surfaces 28, ux-journeys 17, large-text-controls 16, file-entry-audit 10, export-workflow 10.

## Operating rules added after plan approval (dispositions, not plan edits)

- **Spanning CI failures (STANDARDS c2r4 SHOULD-FIX, accepted):** blame follows the change that caused the failure, excluding N2's mechanical formatting. "Earliest" means execution order and is used for counting. A repair may touch the combined files of all contributing nodes and is reviewed at the strictest of their tiers. A failure that can't be attributed goes to the owner.
- **N2 comparison key:** e2e outcomes are compared by spec file + full test title (line numbers change when files are formatted).

## Owner-approved amendment: N2 acceptance (b) (2026-12-07)

Byte-identical bundles are impossible because Prettier rewraps JSX text. The owner accepted an **explained-diff** proof instead. The minified production builds of `a7d157a` (reference) and `9f9dea1`, both built with `OPSTUDIO_BUILD_ID_EXACT=n2-proof-00000000-0000-4000-8000-000000000000`, have the same 101 non-map paths once content hashes are stripped. Every byte difference falls into one of these documented classes:
1. content-hash filenames and the references to them, Workbox revisions, and the `workbox-<hash>` chunk name;
2. JSX text children split into adjacent string literals (`"a b"` → `"a","b"`), which renders the same text;
3. in `sw.js`, minifier local-variable renames and precache entries reordered by hashed filename;
4. two whitespace-only JSX text changes: in `src/components/common/Footer.tsx`, `{' '} by zeitgeese` collapses two spaces to one; in `src/components/common/AudioImportProvider.tsx`, an 8-space whitespace-only text run between `</summary>` and `<div>` inside `<details>` collapses to one space. Accepted; visually identical under default white-space handling. *(Correction 2026-12-07: the approved text attributed both changes to Footer.tsx. The STANDARDS r1 review found the second is in AudioImportProvider.tsx. Same class and same effect; the location is now stated correctly.)*

Evidence: comparison scripts `/tmp/opps-landing/cmpmin.py` and `show.py` (lead-run). Gates (c) debug-check, (d) check and (e) e2e equivalence still apply.

**Proof evidence, re-run after the STANDARDS r1 review (lead-run, 2026-12-07):**
- (a) Determinism: `a7d157a` built twice with the pinned ID → `diff -rq` **identical**. So the class-3 `sw.js` differences come from the input change, not run-to-run noise.
- Comparison with collision handling: same-named chunks are paired as multisets, and the script asserts no file is dropped. 101 raw files on each side; **0 base-name collision groups**. 87 identical, 4 refs-only, 8 JSX string-split, 2 residual (`index-*.js`, `sw.js`). The residual tokens are exactly the class 3 and class 4 items above.
- AST equivalence from the **pre-format** tree: `prettier --debug-check` on all 334 changed files at `a7d157a` reports **no AST change**. Six test files (two in `src/test/components`, four in `tests/e2e`) are not idempotent in one pass. For each, pass 1 to pass 2 is AST-checked clean, and pass 2 equals the committed file.
- Running `prettier --write` on the `a7d157a` tree reproduces `9f9dea1` byte for byte on all 334 files: the commit is pure Prettier output.
- Ancestry: `a7d157a`'s parent is `81cce81`. `428eefe..81cce81` touches only `docs/landing/**`, so the e2e baseline at `428eefe` applies.
- Known limit: Prettier's AST comparison normalises JSX text whitespace. That area is covered by the bundle comparison (classes 2 and 4) instead.

## N2 STANDARDS r1 dispositions (rung 1, claude-opus-5-5; 0 blockers, 4 should-fix, 5 nice-to-have)

- SF1, an empty build-ID override freezes the PWA cache identity: **fixing** in repair R-N2 (Codex). Gated re-review follows.
- SF2, the comparison script could drop chunks with the same name: **closed**. Re-ran with multiset pairing and a no-drop assertion; there were 0 collisions.
- SF3, the normalisations could hide changes, and it was unclear whether debug-check ran pre-format: **closed**. Pre-format debug-check is clean, and the commit is reproduced byte for byte from Prettier (see evidence).
- SF4, evidence gaps: **closed**. (i) evidence recorded above; (ii) class 4 location corrected; (iii) determinism shown; (iv) ancestry confirmed.
- NICE-TO-HAVE:
  - legacy-shell fixture reformatted: **fixing** in R-N2, since the spec calls the fixture immutable.
  - document `OPSTUDIO_BUILD_ID_EXACT`: comment added in R-N2.
  - acceptance (1) wording versus the `vite.config.ts` edit: covered by acceptance (a), "pin via env or config".
  - title-only e2e matching is weak evidence: acknowledged; the unit-suite equality is the strong signal.
  - **left for owner/later:** `eslint-config-prettier`; adding `format:check` to `npm run check`; widening `.prettierignore` in case `prettier .` is ever run.

## R-N2 review round 1 (543a88c; rung 1, claude-opus-5-5)

- **SPEC** (0 blockers, 1 should-fix, 3 nice-to-have): all 6 criteria pass.
  - The should-fix asked for evidence, now supplied and **closed**:
    - the fixture tree hash `8dde566e…` is identical at 428eefe, 81cce81 and 543a88c;
    - 428eefe is an ancestor of 81cce81;
    - stale-worker fails identically at 543a88c and 428eefe (step 0, "Load demo kit" never appears; page snapshot empty), so the failure is pre-existing and **owned by N1**.
- **STANDARDS** (0 blockers, 2 should-fix, 5 nice-to-have):
  - SF1, a non-empty pin left in CI freezes deploys: **fixing** in R-N2-2 (refuse in CI without an explicit opt-in).
  - SF2, "deploy doesn't gate on verify:pwa": **refuted**. `npm run build` already runs `verify:pwa`, and every Quality job calls `npm run build`. The freeze was a scenario raised in review, not an observed incident.
  - Nice-to-haves: trimming and the unit test are being done in R-N2-2; the UUID requirement will be documented in R-N2-2. Logger plumbing (`config.logger`) is left for later.

## R-N2-2 review round 2 (4641f06; rung 1, claude-opus-5-5)

- **SPEC** (0 blockers, 1 should-fix, 4 nice-to-have): all 7 criteria pass. The should-fix, "could CI break?", is **closed**: `git grep` finds `OPSTUDIO_BUILD_ID_EXACT` nowhere outside the function, its test and `vite.config.ts`. No workflow, Playwright config or npm script sets it.
- **STANDARDS** (0 blockers, 2 should-fix, 6 nice-to-have):
  - SF1, detecting CI can be bypassed (`CI=false` on deploy platforms, or a laptop build): **fixing** in R-N2-3. The opt-in is now required everywhere and CI detection is removed.
  - SF2 (same as SPEC's should-fix): **closed** by the grep.
  - Nice-to-haves going into R-N2-3: fail-fast UUID check, a contract test against the verify:pwa regex, sturdier error matching, a test for a blank pin with CI set, and a "keep pure" comment.
  - Left as is: pins with invalid characters are sanitised rather than rejected (both sides of a comparison are sanitised identically), and the `vite.config.ts` warning wiring is covered by manual builds only.

## R-N2-3 review round 3 (50e477d; rung 1, claude-opus-5-5): final

- **SPEC** (0 blockers, 1 should-fix, 4 nice-to-have): criteria A–F pass. The should-fix was a docs grep: the only doc mentioning the variable is this file, a historical record. **To reproduce the N2 proof now, also set `OPSTUDIO_ALLOW_PINNED_BUILD_ID=1`.**
- **STANDARDS** (0 blockers, 2 should-fix, 6 nice-to-have):
  - SF1: the error message doesn't state the cache-rotation consequence. **Not fixed, logged.** The opt-in's name, the doc comment and the build-time warning ("must not be used for deploy builds") already say it. A wording-only change didn't justify a fourth review round. Fold it into the next change to this file.
  - SF2: a pin left in a shell now also stops Vitest, the dev server and preview. **Accepted** as fail-closed behaviour; the error names the variable.
  - Nice-to-haves, **listed for owner**: share one UUID regex constant across verifier, function and test (drift fails closed today); drop the `node:crypto` import, or reword the "keep pure" comment's reason; a single throw assertion; extra matrix cases (opt-in without a pin, check order, variant nibble, full ID shape); show the rejected value in the UUID error; consider removing the pin feature once no reproducibility check needs it.

## Owner-approved amendment: N1 product-regression scope (2026-12-08)

N1 found 12 baseline tests that fail on real product behaviour from the drum redesign, not on stale expectations:
- 5 large-text overflow at 390px/200%;
- 1 missing initial focus on Restore saved work;
- 1 enabled Apply fill contrast (1.10:1 vs ≥3:1);
- 4 OP-XY light-appearance control contrast;
- 1 phone pad key 12 containment.

The owner chose **fix in N1**. N1's src scope is extended to minimal CSS and focus fixes, in the redesign's visual language, that make these existing tests pass **unchanged**. Each visible change is listed for the owner device-check sheet. These fixes run as a separate Codex step after the N1 test-reconciliation continuation (attempt N1-2), so no two engines edit the worktree at once. They are covered by N1's cold review.
- **Scope note (lead, 2026-12-08):** the continuation (N1-2) found two more reachable product failures of the same class, which the lead brings under this decision:
  - an explicit "Add sounds to MIDI 73" target is overridden by the detected pitch (C3) in import review;
  - control contrast at 1056px in the loaded focus editor (2.26–2.68 against the original thresholds).
  N1's product-fix step now covers **14** cases.

## Lead decision: N1 CI scope and follow-ups (2026-12-08)

`Quality` runs these jobs on push and pull_request:
- `quality-and-chromium`: full Chromium production, plus storage, dev-origin, recording and stem;
- `macos-visual`;
- `browser-regressions`: the functional spec list on firefox, webkit, Mobile Chrome and Mobile Safari.

`scheduled-browser-matrix` (full production suites on every browser) runs **only** on schedule or workflow_dispatch, so it is skipped on the landing PR. N1's done condition is therefore every push/PR `Quality` job green, which is GRAPH's G-ci on the landing PR.

Failures that only affect the scheduled matrix are recorded as a **tracked follow-up list for the owner**, not N1 blockers:
- Firefox closed-`<details>` pending transitions that stall the `settle()` helper (engine behaviour, with a standalone reproduction);
- WebKit/Mobile Safari local Tab-order policy (a macOS WebKit default; CI runs WebKit on Linux);
- the 390px/200% overflow in `devices-no-device` (the Devices workspace is removed in N3);
- the mobile `drum-approved-journey` 24-versus-12 pad count;
- mobile `studio-appearance` selected-outline colour;
- the mobile exhaustive drum-table overflow and modal-interception cases, unless they also appear in the push-gated functional list.

N1 still fixes, under the owner-approved product-regression decision:
- OP-XY light table-control contrast in Chromium, which is an approved scope extension;
- the WebKit (1) and Mobile Chrome (6) failures in the functional list;
- the visual baselines, refreshed one by one from CI artifacts.

## Lead decision: CI-only N1 blockers (2026-12-09)

The first fork CI run on `f9f2ede` (Quality run 48208333006) exposed two problems that local runs hid.

- **Hardcoded evidence paths** in three e2e specs, introduced at `cab49ea`, caused all 63 `quality-and-chromium` failures. `9bb7ab5` resolves them from the optional `OPSTUDIO_EVIDENCE_DIR`, defaulting to the ignored `test-results/evidence/`.
- **Four historical configs** in `docs/verification/task-9-final-evidence/build-{a,b,c,d}.config.mjs` import `vite.config.ts` from an absolute path on a developer machine. Disposition: **owner follow-up, not an N1 blocker.**
  - Nothing runs them: no script or workflow references them, and their target folder no longer exists.
  - They predate the landing (`dc1e1f3`) and are archived evidence.
  - Recommended follow-up: delete them, or make the import relative, in a docs-cleanup pass before the PR is opened for merge.
- **WebKit/Mobile Safari, Linux CI only:** at 390px, `multisample-table-audit` never receives a file-chooser event after "Replace sample". It fails consistently in every CI run since at least `4047e27`, passes at 1440px and passes in local macOS WebKit. It is a functional-list case, so it is push-gated. Diagnosis is routed to X-ASTRA-DIAG (attempt `opps-landing-N1-11`) before any fix.

## N1 closeout (2026-12-09)

**Status: done, awaiting the owner.** All push/PR `Quality` jobs are green on the fork. Four cold STANDARDS review rounds ran (rung 1, `claude-opus-5-5`). The final round, r4, has 0 blockers on manifest `2875b610…`, which matches the files on disk.

Round 4 was declared beforehand as the last AI round. Anything below a blocker after it goes to the owner list.

**Owner actions before merge (with the device check):**
1. Device-check every visible change listed in `docs/landing/N1-report.md`: the "Product fixes", "device checks" and review-repair sections, from N1-8 onwards.
2. Sign off, or reject, the **10 recorded assertion deletions** in the N1 report's "Deleted tests or assertions" table:
   - editor beside keyboard;
   - desktop status below key;
   - bank captions visible;
   - last key within bank;
   - Add sounds and Record on one row;
   - old selected-key luminance thresholds;
   - demo strip ≤64px;
   - keyboard ≤90px below toolbar;
   - performance width ≥ editor width;
   - the face-centre and backdrop-alpha opacity checks, superseded by the composited contrast check.
3. Observation only: the empty drum kit highlights "2 Prepare" while the header reads "01 / PREPARE". This predates N1.

**Owner follow-up list (not N1 blockers). Each was dispositioned "log, not fix" by the lead:**
- **r4 SHOULD-FIX:** the contrast check cannot detect a label covered by another element or clipped by an ancestor's overflow. Suggested fix: a second ink-on clip plus an `elementFromPoint` sweep.
- **Code tidy-ups in `DrumFocusWorkspace`:**
  - simplify the dead `|| inside` term;
  - document that `onSelect` must update synchronously;
  - drop the render-phase ref write;
  - clear `focusWithinDetail` on outside pointerdown, because on WebKit an outside tap can still move focus to the editor after a remount.
- **Tests:**
  - inherited-transition wait;
  - unit-test parameterisation;
  - compact-flip recovery case;
  - an `applyAudioImport` expect-mode option;
  - targetNote-versus-filename precedence;
  - S5 mobile card focus coverage;
  - dead drum `Add sample` branch in focus-entry-audit;
  - about 50 blind `Advanced settings +` toggles;
  - the focus-layout test relies on `page.screenshot()` to flush layout;
  - literal cyan colour.
- **Product/CSS:**
  - StudioShell recovery-dialog selector coupling and focus after recovery;
  - `!important` header borders;
  - `.drum-design-active .studio-dialog` scope;
  - hidden pad-number recolour;
  - phone key rows `min-width: 0` below 390px;
  - multisample guide `min-height: 100%`;
  - `MediaQueryList.addEventListener` fallback for older Safari.
- **Phone coverage gap:** the hardware-cap selected-key appearance test cannot run on either phone profile. This is a scheduled-matrix-only spec.
- **Earlier owner follow-ups:**
  - the scheduled-matrix list (see "Lead decision: N1 CI scope");
  - four historical `docs/verification/task-9-final-evidence/*.config.mjs` absolute imports;
  - the WebKit `modal-cancellation-audit` intermittent, which passed in every later run but was never root-caused.
- **Housekeeping:** delete the diagnostic branch `harness/n1-webkit-probe` from the fork once N1 is accepted.

## Lead decision: N3 review scope (2026-12-09)
- **NINA verification docs:**
  - `docs/verification/nina-devices-hardware-acceptance.md` and `docs/verification/nina-devices-release-evidence.md` are deleted in N3. They are the "NINA plans/docs" that N3's acceptance removes.
  - Every other `docs/verification/**` file is untouched in N3 and is removed wholesale by N4.
  - The round-2 packet wrongly stated that `docs/verification/**` was byte-unchanged. That was a lead packet error, now corrected.
- **Final AI round:** round 2 closed with no blocker, so round 3 is declared the final AI review round for N3. Any finding below a blocker after round 3 goes to the owner follow-up list.
- **Retained items, unused or inert, for the owner list:**
  - `src/midi/browserSession.ts` (`BrowserMidiSession`) has no production consumer after N3. GRAPH's settled decision retains it.
  - The `'devices'` member of the route-lease owner type is unused.
  - Saved setups under the `op-patchstudio.devices.setups.v1` localStorage key are left inert.

## N3 closeout (2026-12-09)
The NINA Devices workspace is removed. The shared MIDI route lease and browser session remain, and the auto-sampling and stem-capture tests pass. Old Devices links, the saved tab and history entries all fall back to Overview, and each path is tested.

**Owner follow-ups**, collected from the final round (round 3) and the retained-item decisions above. All are non-blocking.
- **Tests:**
  - the normaliser's `history.state` preservation is asserted on mount only, not on popstate/hashchange;
  - there is no test for Back onto a stale `#/studio/devices` entry while a recording or workspace modal is open;
  - the N3-report's old/new assertion evidence is split across three round tables, with no single consolidated 9845ef2→b742b53 table.
- **Product:** the MIDI "busy" messages name a single competing owner as fact. They could build the message from `midiRoutes.current()` instead. This exposure predates N3.
- **Docs:**
  - Task 5 of the redesign plan still lists `Modify: src/styles/studio.css`;
  - the launch contract names only the exact `#/studio/devices` form, not the trailing-slash or query variants, and does not mention the in-place replace;
  - a stale "no change… mixed planning records" line remains in N3-report (~1087);
  - the dated removal notes use two date forms.
- **`.planning/HANDOFF.json`:** the `resume_file` and `new_chat_handoff` values still name the deleted handoff. The removal note sits in sibling keys, so tools that read only the pointer will not see it. Decide whether to inline the note.
- **Retained code and data, now unused:** `BrowserMidiSession`, the `'devices'` owner type, and the `op-patchstudio.devices.setups.v1` localStorage key.

## Lead decision: N3b void (2026-12-09)
The 0566700 disposition was one of the settled decisions the owner deferred to the lead. Its premise was wrong, so the lead revises it here:
- **No older version to change.** `src/utils/automaticNoteSplit.ts` and its test are new files in 0566700; neither exists in its parent or in 428eefe.
- **Its only consumer is omitted.** `analyzeNoteRecording` is used only by `InstrumentJourney.tsx`, the native-macOS-host journey that GRAPH omits.
- **The tests can't come across as written.** They depend on the omitted `proof-fixtures/` WAVs.
- **Porting it would add dead code.** Retaining it would add an unused module, which is not an accuracy fix to any live code path.
- **The live detector already handles C6.** The product's note detector is `src/utils/noteSuggestion.ts` (`suggestOriginalNote`). It already has a passing C6 case (1046.5023 Hz, in `src/test/utils/noteSuggestion.test.ts`), plus aliasing and harmonic guards.

N3b is therefore void, and no product files change. The worker stopped correctly under the stop condition; its report is in `docs/landing/N3b-report.md` (37d4fc4).

**Owner follow-up (optional):** `noteSuggestion.ts` decimates to about 12 kHz before analysis. Above C6 it is untested, for example C7 or harmonic-rich tones. 0566700's comment warns that this kind of decimation can select the octave below. A generated-signal probe would settle it.

## N4 notes (2026-12-09)
- **CI triage, N4 head 96086ec** (run 48257464704):
  - `macos-visual` was cancelled before running any step. GitHub's annotation reads: "The job was not acquired by Runner of type hosted even after multiple attempts", alongside a macOS arm64 capacity warning. The runner name was empty and the job ran 0 steps.
  - Cause: infrastructure, not code. Every other job was green.
  - The job was not rerun. The N4-2 repairs push a new head, which reruns the full workflow, so the rerun allowance is still unused.
- **CI triage, b10df04 (run 48261670775) and b5d40bd (run 48263033522):** `macos-visual` was cancelled the same way in both runs. The annotation reads: "not acquired by Runner of type hosted even after multiple attempts", and the macOS arm64 capacity warning appeared. The runner name was empty and the job ran 0 steps. The cause is GitHub-hosted macOS capacity, not the code; every other job was green on both heads.
- **Rerun authorised (flake policy: one rerun with a written infrastructure note):** the failed `macos-visual` job of run 48263033522 on candidate b5d40bd is rerun once. If the rerun also fails to acquire a runner, N4 stays "awaiting CI" and the lead takes it to the owner instead of rerunning again.
- **Owner follow-up (STANDARDS r1 SF-2, out of N4 scope):** three unchanged e2e specs write screenshots into the tree under `output/playwright`, and `output/` is not ignored:
  - `library-collections.spec.ts`;
  - `library-workflow.spec.ts`;
  - `studio-light-appearance.spec.ts` (its `SHOTS` constant points at `output/playwright/opxy-light-20260930/`).
  
  Every Chromium run overwrites 5 tracked screenshots and the untracked `opxy-light-20260930/` PNGs. During the N4 gates, 31 local PNGs were overwritten and could not be recovered; earlier nodes' Chromium runs almost certainly did the same. N4-2 and later runs back up and restore `output/playwright/`. Proposed fix: route these writers through `evidenceFile(...)`, or ignore `output/` and untrack the 5 screenshots.

## N4 closeout (2026-12-09)
`docs/verification` (547 files) is removed and replaced by `docs/verification/README.md`. That README records:
- the tag `archive/drum-foundation-2026-12-07` (`428eefe…`) on the public fork;
- out-of-tree recovery steps;
- an inventory that exactly matches the deletions.

Nothing in the folder was read, so nothing was relocated. Evidence writers now go to ignored `test-results/`. Live docs link to tag-pinned archived files. G-e2e evidence for the candidate b5d40bd is the CI `quality-and-chromium` job on that exact SHA; the last local browser run was at the N4-2 head, and later commits change docs only.

**Owner follow-ups** (final-round findings below blocker, plus earlier routed items):
- **Local absolute paths in reports:** the committed landing reports N1, N3, N3b and N4 contain local absolute paths, including the macOS username and per-user temp paths (e.g. `N4-report.md` ~344 and ~366). These are already pushed to the public fork, whose history already holds that username. Redact across all reports at N9 if wanted. Editing them earlier would invalidate their reviewed manifests.
- **Archive README:**
  - It says "Tests now write evidence to `test-results/evidence`". The three `output/playwright` writers (see N4 notes) still write into the tree, so reword it when those writers are fixed.
  - Recovery and blob links trust a movable tag. Consider pinning to the full commit `428eefea…` or protecting the tag with a fork tag ruleset.
- **N4-report:**
  - The recovery transcript shows the clone command without the quotes that the space-containing path needed.
  - "recording job" should read "recording step of `quality-and-chromium`".
- **Recurring CI capacity problem:** `macos-visual` failed to get a hosted macOS arm64 runner on three consecutive heads. If it keeps happening, consider a fallback, such as allowing a manual dispatch or a longer queue, before N9's final G-ci.

## N5bd notes (2026-12-09)
- **CI triage, c56b384 (run 48272530383) and a3eef2d (run 48277196099):** `macos-visual` was cancelled again: the runner was never acquired and the job ran 0 steps. Every other job was green. Neither was rerun, because a new head was coming.
- **N5bd-3 attempt failed:** the Codex provider stream disconnected mid-run, with no commits. N5bd-4 re-ran the same brief, picked up the partial test edits and finished all 17 round-2 items (13fce2e..6573190).
- **Worker browser gates incomplete, local host unusable:** the worker's local full Chromium run timed out once after the Mac went into clamshell sleep (pmset log), and again on a layout-predicate timeout while the page was stalled. The lead re-ran `exhaustive-surfaces` locally with sleep blocked and got 5 scattered 5 s timeouts across unrelated surfaces (donate heading, overview landmark, animation settle), with host load average around 116 on 10 cores from unrelated processes. Local browser timings are therefore not evidence either way.
- **G-e2e evidence for N5bd is CI on 6573190 (run 48368393766):**
  - `quality-and-chromium`: 126 suites / 1,368 unit tests; full Chromium 282 passed, 6 skipped, 0 failed (1 worker);
  - all four `browser-regressions` jobs (firefox, webkit, Mobile Chrome, Mobile Safari) green;
  - `macos-visual` cancelled before any step ("not acquired by Runner of type hosted even after multiple attempts", macOS arm64 capacity). Cause: infrastructure, not code.
- **Rerun authorised (flake policy: one rerun with a written infrastructure note):** the cancelled `macos-visual` job of run 48368393766 on 6573190 is rerun once. If it again fails to get a runner, N5bd's visual gate stays "awaiting CI" and goes to the owner list with the capacity follow-up, and later nodes proceed.
- **macos-visual rerun failed:** the authorised rerun (run 48368393766 attempt 2) was again not acquired by a hosted runner (0 steps), and so was the docs-only head cd48d01 (run 48379708804; every other job green). No more reruns for N5bd. The visual gate stays "awaiting CI" and moves to the owner list with the capacity follow-up; later nodes proceed.

## Lead decision: one delta-only round 4 for N5bd (2026-12-09)
Round 3 was declared the final AI round. Both round-3 reviewers independently found, and the lead verified, a **regression introduced by the round-3 fixes**: item 10 makes the WAV parser report `wValidBitsPerSample` (e.g. 20 valid bits in a 24-bit container), planning passes 20 through, and the now-strict encoders reject it, so a file that exported at 24-bit before round 3 now fails at Original depth. Shipping a known regression to the device check is worse than one more narrow round, so:
- **N5bd-5 (Codex) fixes, test-first:** (1) planning rounds unsupported integer source depths up to the next supported depth (WAV 8/12/16/24, AIFF 8/12/16/24/32), with import→Original export tests for 20-in-24 on WAV and AIFF; (2) generated output folders added to ESLint `globalIgnores` (STD SF2 / SPEC N1); (3) loader-level negative tests for missing original bytes on the session and library routes (SPEC SF2 / STD SF3); (4) retry the full read when the fmt chunk straddles the 64 KB window (STD N4).
- **Round 4 reviews only the N5bd-5 delta**, on both axes. Any finding below blocker after it goes to the owner list with no further AI round. A blocker comes to the owner.
- **Disposition of SPEC SF2 / STD SF3 as stated:** rejected on the evidence. With no original bytes, `restoreSourceFile` synthesises the app's own stored-audio payload (magic `OPAS`, not RIFF); `parseWavHeader` throws, the error is caught and classification falls back to metadata. Legacy non-app payloads passed there are the stored original bytes. The test-layer gap is real and is closed by item (3).
- **Owner list (round-3 nice-to-haves, not fixed):** a single library download silently does nothing while another export runs, and it now shares the batch status line and Cancel button (SPEC N2 / STD N5; also make the batch `finally` clear the controller only if it is still current); legacy 24-in-32 extensible int records still show the int32 "reduced to 24-bit" note, because only `isFloat` is repaired at load time (STD N6); a long-filename 390 px check of the library preflight list when the visual gate can run (SPEC N3 / STD; CI Chromium, which includes the 390 px library journey, is green).

## N5bd closeout (2026-12-09)
N5 (b) and (d) are done. Float sources (including WAVE_FORMAT_EXTENSIBLE float and legacy records re-classified at load from their stored header) export at Original depth as 24-bit PCM through the specified quantiser, with a persistent warning on every float→PCM export path: editor single export, library single download and library batch. int32 WAV sources export at 24-bit with the plain note; AIFF keeps int32. Unusual integer depths (e.g. 20 valid bits) are rounded up to the next supported depth in planning, and the encoders are strict. ESLint `no-console` (allow warn/error) applies to all linted source, with the `scripts/**` override and generated output folders ignored.

- **CI triage, 31a46b1 (run 48391722348), firefox job 148617095974:** one flaky test, `table-control-audit.spec.ts:52` "drum table 1440px clear and undo restore a loaded pad". On the first attempt the Clear button was still disabled after 5 s, because the demo kit had not finished loading. It passed on retry #1. `failOnFlakyTests` makes the job fail on a flaky result. The test loads the demo kit and clears a pad; it touches none of the N5bd-5 code (depth rounding in export planning, the `restoreFloatSource` window retry, ESLint ignores). The same test passed on 6573190 and cd48d01, and on every other profile in this run. Classified as a timing flake, not a code defect.
- **Rerun authorised (flake policy: one rerun with a written triage note):** the failed firefox job of run 48391722348 is rerun once. If it fails again, it becomes an N5bd owner item: a timing fix for the test, with the demo-load wait as the likely cause.
- **macos-visual:** cancelled again on 31a46b1 (no hosted runner). N5bd's visual gate stays "awaiting CI" (see the N5bd notes).

**Owner follow-ups (final-round findings below blocker, plus earlier routed items):**
- **25–31 valid-bit WAV sources lose bits without a note (r4 SHOULD-FIX, both axes):** an extensible PCM file with e.g. 28 valid bits in a 32-bit container is cut to 24-bit, and the int32 note only fires at exactly 32. Suggested fix: the note fires when `originalBitDepth > 24 && plannedDepth < originalBitDepth` (WAV), reads "`n`-bit integer audio is reduced to 24-bit", and gets a test at 28.
- **Corrupt stored depth (r4 STD):** a non-positive or non-finite stored `originalBitDepth` (only possible from corrupted JSON) now rounds to 8-bit silently. Treat it as unknown (16-bit fallback with its warning).
- **Tests (r4 SPEC/STD):** depth-rounding rows at the band edges (9, 13, 14, 17, 25, 28, 33, 40, plus identities and undefined/0); an exact sample-value check for the 20→24 widening; a test that authored folders named like ignored ones (e.g. `src/output/`) stay linted; extensible PCM straddling the window stays non-float.
- **Header-window retry (r4 STD):** bound the retry read to `fmtOffset + fmtSize`; avoid retrying on a genuinely corrupt small fmt; replace error-message string matching and the second chunk walker with fields or typed errors from `parseWavHeader`; share the encoder depth lists with planning.
- **Library single download (r3):** silently ignored while another export runs; it now shares the batch status line and Cancel. The batch `finally` should clear the controller only if it is still current.
- **Legacy 24-in-32 records (r3):** still show the int32 note because only `isFloat` is repaired at load time.
- **390 px:** long-filename check of the library preflight list once the visual gate can run.
- **Owner list from earlier rounds:** caching hazard counts per AudioBuffer; counting only the exported in/out range.
- **Rejected on evidence (recorded so they are not re-raised):** r3 "missing bytes misclassified from the synthesised payload" (the payload is OPAS, not RIFF; covered by load-path tests in 955dc47); r4 "session-loader test bypasses the depth check" (`decodeSampleData` passes `metadata.bitDepth`, which the test sets); r4 "tracked code hidden by the new ignores" (the ignored folders hold no tracked code).
- **Firefox rerun on 31a46b1** (run 48391722348 attempt 2, job 148637011380): **success**. N5bd CI is green apart from `macos-visual` (capacity; owner list).

## N5a notes and closeout (2026-12-09)
N5 (a) is done. One pure module (`src/utils/multisampleZones.ts`) defines the root-note invariant (unique roots among *included* zones, valid 0–127 roots) and the export key ranges, computed over the exportable set (included zones with audio, lowest from 0, highest to 127, no holes). Conflicts are derived from state, never stored, and are enforced where state is read: flags in the table, focus view and keyboard; the device-export preflight and generator; and the explicit choice flows. User-initiated conflicting changes (explicit drop, root edit, re-include, file replacement) go through one app-wide FIFO choice dialog: replace (undoable) / nearest free key / cancel. Multi-file import collisions are resolved in the existing per-file import review. Legacy duplicate sessions, library presets and archives load byte-unchanged with a notice, flags and device export blocked until resolved; archive backups stay allowed. Zones gain an optional persisted `included` flag. Drum behaviour is unchanged from pre-N5a.

- **CI regressions found and fixed during the cycle:**
  - **Drum "Keep unassigned" dropped the file** (CI run 48401629256 on 94b89a8; `file-entry-audit.spec.ts:90` and `:176`, deterministic on every profile). Caused by `cd90824` adding `include: destination !== 'unassigned'` to the drum review destination handlers. The worker first misattributed it by comparing against 94b89a8 instead of 2c818ae; the lead traced it. Fixed test-first in 8670189 → 129c287, with a drum-hunk audit against 2c818ae.
  - **WebKit/Mobile Safari legacy-session e2e seed failed** (`page.evaluate: null`, run 48411229534). Root cause: native Blob writes to IndexedDB abort in Playwright WebKit with `UnknownError` while `tx.error` is null. The seed now writes the app's own `__opPatchBinary` envelope (the production storage format) and rejects with descriptive errors (17c2ad3).
  - **Process lesson:** the worker's local runs under host load covered only touched specs, which missed the drum regression. Later briefs required the drum and multisample specs on several engines regardless of load.
- **CI triage, 17c2ad3 (run 48416365648), Mobile Chrome job 148705431517:** one flaky test, `settings-control-audit.spec.ts:43` "multisample: every visible preset slider supports keyboard change and undo" (`multisample-volume`). After Undo, `aria-valuenow` read 70 where 69 was expected; the test passed on retry #1. `failOnFlakyTests` fails the job. The test file is unchanged since before N5a and passed on chromium, firefox, webkit and Mobile Safari in the same run. N5a did touch the reducer and history code, so this is not ruled out as related. It is triaged as a likely keyboard-slider timing flake, with that caveat.
- **Rerun authorised (flake policy: one rerun with a written triage note):** the failed Mobile Chrome job of run 48416365648 is rerun once. If it fails again, N5a goes back to "awaiting CI" and the lead investigates the slider-undo path (history entries per keyboard step) before proceeding.
- **macos-visual:** cancelled again on 17c2ad3 (no hosted runner). It did pass once on ca25dc5 (run 48411229534), an N5a intermediate head with the same visual surface.

**Owner follow-ups (final-round findings below blocker):**
- **Record or replace on an excluded zone (r2 STD SHOULD-FIX, lead-verified):** `MultisampleTool.handleOpenRecording` sets `expected` to the selected zone even when it is excluded, while `expectedOccupants` lists only included zones.
  - Recording onto an excluded zone that shares a root with an included one fails closed, with a false "replacement target changed" error.
  - "Choose replacement multisample" on an excluded zone with no included occupant adds a zone instead of replacing.
  - No data is lost, but the spec's own resolution path (exclude a duplicate) leads here.
  - Fix options: treat an excluded target as non-replacing; set `expected` from the occupants; or disable Record/Replace on excluded zones with an explanation. Add tests.
- **Recording and choice UX (r2 SPEC/STD):**
  - recording onto an occupied root offers Replace or choose-free but not Nearest (recording is not a "drop"; owner decision);
  - "Replace 1 recordings" plural, and the dropped "If the project changes first, nothing is replaced" sentence;
  - every load now selects the new zone (behaviour change beyond replace);
  - the capacity text is duplicated in the dialog;
  - focus return after the dialog closes;
  - the FIFO head (a slow fallback decode) blocks ready edits with no pending indicator.
- **Keyboard (r2 STD N1):** a conflicting key's click handler re-finds the first *included* occupant (which may have no audio) instead of the mapped range index.
- **Provider internals (r2 STD N5, N6):**
  - `inspect()` runs `appReducer` during render;
  - invalid load metadata shows the wrong message;
  - `AppContext` and the provider import each other;
  - the occupant identity check is positional (fails safe on a reorder).
- **Forward compatibility (r2 STD N7):** older builds ignore `included: false`, and their generator turns an excluded duplicate into an invalid region (`lokey > hikey`). Consider bumping the archive/session version, or a feature flag, when any zone is excluded.
- **e2e seed (r2 STD N8):** it hand-copies the private binary envelope (export an encoder for tests), and the legacy test unticks whichever zone is selected (select legacy-b explicitly).
- **Invalid-root backups (r2 STD N9, pre-existing):** archive import rejects roots outside 0–127, so backups of invalid-root legacy projects may not re-import.

## N5c notes and closeout (2026-12-10)
N5 (c) is done.
- **Decoding at the header rate.** Supported WAV (PCM 8/16/24/32, float32/64, extensible), AIFF and AIFC imports decode at their own header rate through one boundary (`src/utils/nativeAudioDecoder.ts`: bytes plus parsed header in, channel data at the header rate out). All live and offline Web Audio contexts come from one injectable factory (`audioContextManager`).
- **When native-rate decoding is impossible** (the browser can't create a context or buffer at the header rate, a browser decode returns the wrong rate, or the header rate is below 8000 Hz), every intake route asks for explicit consent: the import provider, both upload hooks and the slicer. The choices are **Import resampled** or Cancel, and nothing is decoded or committed before consent.
- **Accepted fallback samples** store both rates and a resampled marker, and show a persistent notice. "Keep original" is disabled for them, and export needs an explicit target rate.
- **Legacy stored samples** whose buffer rate differs from the stored original rate are flagged at read time. Stored data is never rewritten. Restoring already-saved data falls back to the legacy decode instead of failing.
- **Corrupt or unsupported files** get an ordinary error, not a resample offer.
- **The N5(b) float path** is preserved.
- **Review cycle:** four rounds, ending with both axes at 0 blockers / 0 should-fix on manifest f0980eaa….

- **Lead decisions during the cycle** (owner deferred these to the lead):
  1. One injectable AudioContext factory, and one decoder boundary.
  2. Explicit fallback: "Import resampled" or Cancel. Both rates are stored, the marker is persisted and the notice is persistent.
  3. Keep original is disabled for fallback samples, and export needs an explicit target. Target 0 is blocked.
  4. **Owner-visible:** legacy samples whose buffer rate differs from the stored original rate are treated as resampled. This is derived at read time and never rewritten, with notice, Keep original disabled and a re-import hint.
  5. The N5(b) float path is preserved.
  6. **Round 3:** a header rate below 8000 Hz is a native-rate limitation that leads to the consent offer, because storage, archive and slicer payload floors stay at 8000. The lead's own round-2 brief had relaxed this and caused the round-2 blocker (a natively imported 4 kHz sample made every project save throw).
  7. **Archive format, owner-visible:** only the descriptive `metadata.sampleRate` archive field was relaxed, to finite, > 0 and ≤ 768000, with fractions allowed. It records the original header rate, which can be below 8000 after fallback or fractional for classic AIFF rates such as 22254.545 Hz. No new persisted field was added, and payload floors are unchanged. Older builds will reject archives that contain such a sample.
- **Lead decision: delta-only rounds 3 and 4 for N5c** (the same exception as N5bd round 4).
  - Round 2 had a BLOCKER from both reviewers (decision 6 above), plus a SPEC BLOCKER on the F12 test.
  - Round 3 had no blocker. Round 4 was still needed for two reasons:
    - SPEC rejected one existing-test change under GRAPH's test-integrity rule, which the lead may not set aside;
    - STANDARDS found a round-3 regression: an unbounded decode-only `OfflineAudioContext` sized from estimated frames.
  - Round 4 was limited to four items (H1–H4). Both axes then approved with 0B/0S.
- **Reviewer disagreements, resolved on evidence:**
  - **Round 2, F12 observer:** SPEC was right that an in-page click skips Playwright's actionability checks, because the new consent overlay sits inside the slicer. The observer was hardened. SPEC's other point, that "any-length enabled window" is a weakening, was rejected, because poll latency is not a product property.
  - **Round 3, AIFF test (b):** SPEC rejected it and STANDARDS approved it. The lead verified that the legacy `aifParser.validateSampleRate` clamps rates below 8 kHz to 44100, and only the header override in `audioFormats.ts` restores the real rate. The coverage was restored in round 4, and the builder's mutation check confirms the new leg fails without the override.
- **Approved existing-test changes:**
  - the AIFF fixture structural fixes;
  - explicit preflight targets in two `deviceExportPreflight` tests, replacing silent target-0 legacy export;
  - header-derived expectations in `loop-editor.spec.ts` and `slicing.spec.ts`, replacing device-rate decodes;
  - the N5(b) e2e injection boundary;
  - failure-path injections now use real native-rate causes;
  - two round-2 sub-8 kHz assertions;
  - the F12 slicing observer.
  Each change was approved by the cold reviewers. Old and new are in `N5c-report.md`.
- **CI triage:**
  - **Mobile Chrome rerun on 17c2ad3** (run 48416365648 attempt 2, job 148716291575): success, which closes the N5a rerun.
  - **0d8a22a (run 48430497202):** Firefox `slicing.spec.ts:288` failed under fail-on-flaky (fail, fail, then a pass on retry 2) at "Stop enabled after Select sound 2". It was not rerun. Diagnosis:
    - the base and the head each passed 50/50 locally;
    - a timing probe showed a legitimate 0.354 s one-shot audition that a delayed poll can miss;
    - the cause was a latent test race, fixed by the reviewed F12 observer.
  - **994aa4f (run 48439512765) and c776f71 (run 48448466210):** every functional job was green. macos-visual was cancelled or queued for a runner.
  - **c0ce99d (run 48452682647), the final N5c head:** quality-and-chromium, firefox, webkit and Mobile Safari green, and **macos-visual passed** on a hosted runner. Mobile Chrome failed under fail-on-flaky: `settings-control-audit.spec.ts:43` "multisample: every visible preset slider supports keyboard change and undo" (`multisample-velocity-sensitivity`) still read `aria-valuenow` 21 after Undo, then passed on retry #1. This is the same test that flaked on Mobile Chrome on the N5a head 17c2ad3 (`multisample-volume`, 70 against 69). N5a's triage said a recurrence means investigating the slider-undo path, so it is not rerun: it becomes repair node **R-N5a**, owned by N5a, which changed the reducer and history code. N5c's diff does not touch the slider or history code.
- **Known failures outside N5c, not changed:**
  - **Firefox `export-workflow` "resample NaN"**, `value(1500)` = 0.50033 against 0.5 ± 1e-4. A raw `OfflineAudioContext` probe shows Firefox's 44.1→22.05 kHz resampler has a DC gain of about 1.00066. This spec gates only Chromium in CI.
  - **Mobile Safari `export-workflow` "normalise Infinity"** failed once locally. It then passed 10/10 at both 49b8050 and 994aa4f, so it is classified as an intermittent, pre-existing failure.
- **Audit caveats:**
  - Builds N5c-4 and N5c-6 through N5c-9 resumed existing Codex threads with `t3_thread_send`. T3's thread record confirms provider codex and executedModel gpt-6.1-sol for every run, but it does not display the pinned options (`reasoningEffort` high, `serviceTier` default). The single-family property holds, and every review was a fresh `delegate_task` with confirmed options.
  - At the lead's direction, the worker deleted its temporary `/tmp` evidence logs from rounds 1–3. Four report citations now quote the transcribed results. In future, evidence is moved somewhere durable, not deleted.
  - Process lesson: the lead's round-2 brief (F3(d)) caused the round-2 blocker. Briefs that relax an input limit must check every downstream persistence limit first.

**Owner follow-ups (final-round findings below blocker, and decisions):**
- **Decide:** for the Firefox resample-NaN case, either use a Firefox-specific tolerance or leave it ungated (today it isn't gated in CI).
- **Decide:** whether Cancel on the provider's resample offer should drop only the offered files rather than the whole batch. Today it drops the batch.
- **Consent flow:**
  - overlapping consent requests silently resolve the earlier one as cancelled;
  - the slicer runs its own source inspection after the header and size checks, so a compressed sub-8 kHz AIFC gets a pointless consent offer, a non-WAV file shows a generic message, and an 8-bit file near 64 MiB names the 128 MiB limit;
  - slicer focus-return when the dialog reactivates.
- **Decoder:**
  - main-thread PCM decoding with about 2× peak memory;
  - WAV `data` size 0 followed by real chunks reads those chunks as PCM;
  - the fallback has no device-rate floor;
  - header rates above 768 kHz reach fallback, then archive metadata rejection;
  - the bare `catch` in `storedAudio` drops the native cause;
  - the deliberately cause-less capacity error needs a comment and an assertion.
- **Code tidy-ups:**
  - DrumTool calls `nativeRateFailure` twice and uses `!`;
  - implicit-any `metadata` in `SliceAudioModal`;
  - the import sits at the end of `sampleRateStatus.ts`;
  - the OP-1 preset parser bypasses the shared decoder (low risk; its output is already at the header rate).
- **Test gaps:**
  - multisample upload-hook consent (later partly covered);
  - AIFF 8-bit and AIFC little-endian/float values (later covered in round 2);
  - a 24-bit `twos` exact-value test;
  - a DrumTool no-provider message test;
  - padded stereo stride;
  - a string-typed archive rate;
  - the 8000 boundary in the slicer decoded-rate check;
  - the H3 test should assert length exactly 1;
  - consent tests should also spy the native decoder;
  - the F12 witness should record `hitTarget`;
  - no real-engine e2e for browser-decoded compressed AIFC/WAV;
  - the e2e 48 kHz setup patches `window.AudioContext` instead of going through the factory;
  - the harness writes `textContent` into a React-owned node.

## RCI notes (2026-12-10)
- **Owner approval:** the owner chose the lead's suggestion of a self-hosted macOS runner, and authorised Codex to set it up and to edit the `macos-visual` job in `.github/workflows/quality.yml`.
- **Workflow change (9f43d6c):** `macos-visual` now runs on `[self-hosted, macOS, ARM64, opps-visual]`, and never runs for scheduled runs or pull requests from external forks. Fork PR approval policy: `all_external_contributors`.
- **Runner setup:** runner `opps-visual-mac` uses an isolated Playwright browser cache. Chromium install had hung on a privacy-blocked file read; the isolated cache fixed it. A per-user LaunchAgent keeps the Mac awake on AC power.
- **Verification:** 12/12 visual tests passed on the runner (`RCI-report.md`), and every later head ran `macos-visual` there successfully.
- **Review:** this is security-related work. The lead's brief dictated workflow lines, so Claude is in the contribution set and the owner must review it (SPEC + STANDARDS). That review is pending.

## CI triage (2026-12-10)
- **recovery-integrity flake (run 48465618725, 93a06dc):** `quality-and-chromium` failed under fail-on-flaky. Storage-integration `recovery-integrity.spec.ts:157` ("stale storage owner detects another revision") threw `SessionRevisionConflictError` and passed on retry #1. It was the first occurrence; the likely cause is a race between the test and the live app writing to the same store. It has not recurred in any later run. A recurrence becomes a repair node owned by the storage node.
- **Correction (lead):** the per-push `browser-regressions` jobs run an explicit spec list (`quality.yml`, browser-regressions step). A green CI therefore did not cover 26 local Firefox/WebKit dev-mode failures, and the lead's first not-a-regression disposition was withdrawn. A base comparison at cf25224 then matched HEAD spec for spec, so all 26 predate this work.

## R-N5a closeout (2026-12-11)
- **Root cause** (proven locally, inferred for Linux CI; `R-N5a-report.md`, round 7 failure log):
  - An autosave status text change committed between pointerdown and pointerup on Undo.
  - The flex-wrap toolbar reflowed, so pointerup landed on the "Project" summary and the click went to the parent, and no UNDO was dispatched.
  - Local reproduction needed CPU contention (about 1 in 50).
- **Fixes:**
  - **Toolbar:** a grid with a fixed, state-independent status track. The base layout is stacked.
  - **One-row floors:** both a rem and a px floor (compact: 59.75rem and 956px; full: 65rem and 1040px), derived from measured content with ≥10% name slack on both macOS and Linux fonts.
  - **Short labels** in the compact band, with the full sentence kept for assistive technology.
  - **Phone status:** a fixed two-line reserve in stacked phone layouts.
  - **Error/Retry** sits on its own row.
  - **Multisample settings hardening** (independent of the root cause; kept): the panel reads context directly, dispatches one field per change outside state updaters, ignores same-value changes, and resets in one batch.
- **Owner decisions:**
  - new toolbar look and 8 macOS baselines (a2693df);
  - two new review cycles (c2, c3);
  - short labels in the compact band;
  - two-line phone status;
  - CI step split.
- **CI step split (owner-approved `.github` edit, 373bd9b):**
  - The toolbar layout spec runs in its own step: 182s against a 360s global timeout.
  - The main production step dropped from 853s to 631s; its timeout of 900s is unchanged.
  - Test count parity: 295 + 117 = 412.
- **Final round dispositions (cycle 3, manifest c6ee0f4b…):**
  - **STD S1, not fixed; owner item:** if the main production step fails, the toolbar step is skipped (implicit `success()`), so its 117 tests don't run in that red run. The fix (`if: ${{ !cancelled() }}` plus a separate `--output`) changes workflow behaviour beyond the owner's allowance. The SPEC reviewer classed the same point as report-only.
  - All other findings are nice-to-haves and go on the owner list below.
- **Lead error, corrected:** the lead first called the 390px/200%-text status ellipsis "pre-existing". This branch introduced it. The SPEC reviewer caught the error; the owner then chose the two-line reserve.
- **Owner list from R-N5a:**
  - **CI step behaviour:** let the toolbar step run after a main-step failure.
  - **Labels:** confirm the extra short labels "Ready" and "Save failed".
  - **Coverage:** add the toolbar spec to the per-browser list. Note there is no WebKit runtime evidence yet for the two-line reserve or the nested container-query `or`, and the computed `::before` content check may not be portable to WebKit.
  - **Stale widths:** retarget the stale 52rem save-state widths.
  - **Status clipping:** a silent third-line clip above 200% text; consider `-webkit-line-clamp`.
  - **Test gaps:** the 32rem two-line rule copy is untested in isolation; the "≤2 lines" height check is vacuous (scrollHeight is the real guard); there is no exact 1040px sample at 100%; 1440 isn't asserted as full row; there is duplicate line-height assertion and boundary-sample redundancy.
  - **CI filter:** anchor the `--grep-invert` pattern.
  - **Compact floor margin:** 2.04px on Linux at a 16px root, kept because the 1024px contract needs it.
  - **Short labels:** they come from CSS `attr()`, so page translators don't translate them.
  - **Undo stability:** a web-font swap still moves Undo by 10.77px (the tests wait for `document.fonts.ready`).
  - **Pre-existing:** the error row pushes content below the toolbar; "Save failed · Retry" text appears in the another-tab conflict without a Retry button.
  - **Earlier rounds:** mock dispatch identity, drum guard parity, import clamp echo.
  - **Local captures:** untracked captures under `output/playwright` were overwritten by full local runs (not committed).
- **Before N9:** done at 73c0830 (see "N9 preparation" below). Rewriting history to remove the paths from earlier commits still needs owner OK.

## N6 notes and closeout (2026-12-11)
- **Delivered:**
  - **AppContext:** the provider value is memoised over all nine values. Each of the 4 memo assertions fails on its own when `useMemo` is removed. Unchanged-value consumer renders went from 2 to 1.
  - **Drum keyboard:**
    - `touch-action: none` is set on the pad buttons only; tabs, header and gaps still scroll.
    - Pointer activations are tracked per pointer, with no time window.
    - Non-primary buttons are ignored.
    - Pointer state resets on bank switch, breakpoint change, phase change and window blur. A window-level `pointerup`/`pointercancel` fallback catches off-pad lifts.
    - The pin is CSS `sticky`, lifted to the drum workspace root. It holds through Advanced settings.
  - **Tests:** unit tests, plus a Mobile Chrome/Mobile Safari e2e covering scroll targets, a different pad per pass, exact play counts, hidden in the Try/Export phases, and pinned again in Prepare.
- **Lead dispositions:**
  - **r1 S4 rejected on evidence.** The reviewer said the pinned keyboard covers a sticky toolbar. In fact `.studio-shell .studio-toolbar` is `position: static`; the reviewer didn't have `studio.css`.
  - **Footer outside the pin.** The 428px footer is outside the pin boundary: the 321px keyboard can't stick past it. IntersectionObserver + fixed was rejected to avoid placeholder and layout-shift complexity.
  - **Approved test-setup completions** (no expectation changed):
    - `importPresetFile: vi.fn(async () => {})` added to 7 pre-existing context mocks after the field became required;
    - `button: 0` and `pointerId` added to 2 pre-existing pointer fixtures, because jsdom has no `PointerEvent`;
    - `?? ''` on one new N6 assertion only.
  - **e2e procedure:** phase navigation uses real, hit-tested taps; keyboard Enter was rejected. A late PWA notice may be dismissed only through its own control, and only when it is the measured blocker.
  - **Round 3** was a narrow delta-only exception, the same class as N5bd/N5c r4: r2 S1 was a regression introduced by the r1 fixes.
- **r3 final SHOULD-FIX, not fixed (test-only; owner list):** the unit test's "pen leave" step sends a raw `pointerleave`, which React never sees, so the mouse-only leave guard has no coverage. Behaviour is correct per the reviewer. Fix: use `fireEvent.pointerLeave` with `pointerType: 'pen'`, assert the pad is still pressed, then do the window pointerup.
- **Owner list from N6:**
  - **CI coverage:** add `tests/e2e/drum-keyboard-pin.spec.ts` to the browser-regressions list; per push it runs only in the Chromium job today.
  - **Device sheet (N8):** check native iOS swipe and scroll over the drum keyboard. Playwright's Mobile Safari is WebKit emulation, and the swipe is skipped there.
  - **r3 nice-to-haves:**
    - **NH-1:** `useLayoutEffect` for the breakpoint reset, which closes a double-play window when the device rotates mid-tap.
    - **NH-2:** pointerup off the original pad leaves a guard that can swallow one assistive-technology click.
    - **NH-3:** the window fallback uses the bubble phase, so `stopPropagation` defeats it.
    - **NH-4:** arrow, computer-key and MIDI bank changes on mobile skip `resetPointers`.
    - **NH-5:** one bank test passes via the fallback, and a test title is wrong.
    - **NH-6:** the e2e hit-test checks only the button's centre.
    - **NH-7:** a lazy ref is read during render; a `useState` initialiser would avoid that.
  - **r2 nice-to-haves:**
    - assistive-technology click swallowed after an abandoned activation;
    - mouse leave and re-enter plays twice (pre-existing);
    - memo tests depend on a one-off mutation run (suggest a Profiler-based assertion);
    - ancestor `touch-action` and iPad landscape aren't checked;
    - the swipe precondition is fragile;
    - report wording for the mock edits, and line width.
- **Watch (R-N5a):** one local timeout in `toolbar-layout-stability` "Retry save" (`scrollIntoViewIfNeeded`) during N6-2. It passed in isolation and on a fresh full run, and hasn't recurred in CI. If it recurs, open a repair node owned by R-N5a.

## N7a notes and closeout (2026-12-11)
- **Delivered:**
  - **Export key ranges** (`MultisampleZoneMap.tsx`): a read-only region below the multisample keyboard.
    - One row per included source: a decorative bar on a MIDI 0–127 scale, plus a text range.
    - Bars come straight from `multisampleExportRanges()`, the export's own function.
    - On a conflict, rows are marked, no bars are drawn, and the conflict text is shown as plain text (the parent keeps the only `role="alert"`).
    - Excluded and no-audio sources are omitted. There is an explicit empty state.
  - **Peak cache** (`waveformPeakSummary.ts`, `waveformPeaks.ts`): a `WeakMap<AudioBuffer, summary>` holding only frame lengths and min/max trees (64-frame blocks).
    - Fresh channel data is read once per channel per draw.
    - Trim and processing build new summaries. Undo reuses the original buffer's summary.
  - **Stereo `SmallWaveform`:** both channels are drawn. Mono is pixel-identical: 12/12 macOS baselines byte-identical, and an exact-pixel probe found zero changed pixels.
  - **Export unchanged:** three complete ZIP archives are byte-identical to the base, with a permanent hash test.
- **Lead decisions** (2026-12-11; owner-visible, reversible):
  - **Zone map:** no visible zone bars existed, so the minimal read-only region above was accepted.
  - **Cache semantics:** a WeakMap keyed by buffer identity. The plan's "invalidated on undo" is read as "no stale peaks after undo", because Undo restores the original buffer object by design.
- **r1 B1, verified and fixed:**
  - The first cache kept `getChannelData()` views.
  - `useAudioPlayer.ts:880` plays the state-held buffer directly when there is no range and no reverse. The Web Audio "acquire the content" step then detaches earlier views (Firefox implements this), which would blank the waveform after an audition.
  - The regression test detaches all earlier views with `structuredClone` transfer. It was red on ec10280 and is green now.
- **Approved test corrections (node-owned only):**
  - Three getter-count assertions in `SmallWaveformPeaks.test.tsx` changed to per-draw counts (10/2/2), with an independent `buildPeakSummary` spy in all three tests: one build per buffer, none on Undo.
  - One map role assertion was changed for S1.
  - A fixture in the new full-tool alert test now uses the real `midiNoteToString`.
  - One pre-existing mock gained the real `midiNoteToString` via `importOriginal`, with assertions unchanged.
- **Worker process note:** at N7a-4, G-local was started before a focused failure was inspected. This triggered the two-failure stop. It had no consequence.
- **Owner list from N7a:**
  - **r1 N1:** `N7aExportIdentity.test.ts` pins whole-ZIP SHA-256s. A JSZip/pako bump or a legitimate generator change fails it; there is a regeneration comment. Consider hashing `patch.json` plus the sample bytes.
  - **r1 N4:** mono keeps its legacy ceil-step scaling, which leaves a right-edge gap on some lengths; stereo fills the full width. Align them once the baselines may move.
  - **r2 NH-1:** `queryPeaks` assumes whole-number start/end. Round or document it.
  - **r2 NH-2:** the map sort is not total for `null`/`undefined` roots (JSON round-trip of NaN).
  - **r2 NH-3** (pre-existing): `MultisampleTool.tsx:516` alerts use `key={message}`, so identical invalid-root messages collide.
  - **r2 NH-4:** the full-tool single-alert test covers duplicate roots only, not invalid roots. The "resize" test title overstates coverage under jsdom.
  - **Format:** `npm run format:check` flags 4 pre-existing files that N7a didn't touch.

## Owner-approved amendment: N7b scope (2026-12-11)
Discovery (attempt N7b-1, report `docs/landing/N7b-report.md` as of d22b8e3; later overwritten by the final report) found four things:
- both instruments only support selecting one sample at a time;
- `RESTORE_SESSION` clears Undo history, and history is not persisted;
- export preflight estimates the size of complete audio files rather than measuring them;
- export rate, mono and bit depth are global per instrument.

Owner decisions:
- **Undo is session-only.** Processed audio is saved and restored exactly through the existing lossless path, and this must be tested. Undo works within the session and resets on reload, as it does today. No change to the saved-session format.
- **Fit to size makes one plan for all samples.** It picks one rate, mono setting and bit depth for the whole preset by measuring the real export, then applies them as a single undoable settings change. The plan's "per-sample plan" wording is amended to match. No export-generator or save-format change.

Lead decisions (reversible):
- **Where the controls go.**
  - Batch cleanup: a Processing dialog opened from each instrument's Advanced settings. It lists the loaded samples as Carbon checkboxes, with the focused sample checked at first and a Select all option.
  - Fit to size: inside the existing export preflight dialog.
- **Budget and unit.**
  - The budget stays at 8,388,608 bytes.
  - The measured size is the sum of the encoded audio files from the real generator path: complete WAV/AIFF files, including headers and metadata chunks, but not `patch.json` or ZIP overhead.
  - This is a conservative superset of the raw sample data. It matches preflight's "complete audio files" basis, so if the measured size is within budget, the sample data is too.
  - The preflight display itself stays an estimate and is unchanged.

## N7b notes and closeout (2026-12-11)
- **Delivered:**
  - **Processing dialog**, opened from Advanced settings in both instruments.
    - Operations: trim silence (−60 dBFS, 5 ms pre-roll by default), fade in/out (linear or equal-power), and DC removal (|mean| < 1e-4 per channel).
    - It acts on the ticked samples (the focused one starts ticked; Select all is available).
    - One Undo step restores exact Float32 audio and the original N7a waveform peaks.
    - Processed audio saves and restores exactly. Undo history is session-only, as the owner amendment says.
  - **Fit to size**, in the export preflight dialog.
    - It measures the complete WAV/AIFF bytes from the real generator against 8,388,608 bytes.
    - It searches in this order: current settings → lower rates (never above the highest source rate) → mono → 24/16/8-bit (12-bit skipped). Mono and depth are still tried when no lower rate applies.
    - It reports "already fits" (no Apply) or one undoable plan. Otherwise it says "cannot fit" and names the tuple and shortfall.
    - E2e proof: a real download measured 4,400,112 bytes, matching the displayed number, within budget. A drum check matched with include-unassigned both on and off.
  - **Shared export request helper:** `deviceExportRequest.ts`, used by the download hook and by Fit. Generator output is unchanged (the N7a export hashes hold) and the zone-conflict error text is unchanged.
- **Lead rulings:**
  - **r1, F1–F4:**
    - "Never Original" means Fit never *chooses* Original as a reduction step.
    - Drum membership comes from the shared helper.
    - A cleanup too large to keep in Undo needs explicit "Apply without Undo".
    - Trim preserves the loop crossfade length in frames.
  - **Round 3 was a narrow delta-only exception** (same class as N5bd/N5c/N6): every r2 should-fix came from the r1 fixes. Those were the warning wording, keyboard focus, the fit search cut short, and an untested default drum path.
  - **STD r3 N2 refuted on evidence:** the only production caller of `reduceHistory` (AppContext.tsx:2162) passes three arguments, so the new `byteLimit` test parameter always takes its default.
- **Corrected node-owned assertions:** these were approved by the lead and listed in the N7b report, which also gives the red/green evidence for each fix.
  - the 0 → 44100 fit expectations (UI and e2e);
  - the self-referential membership ratio;
  - the below-floor cannot-fit test.
- **r3 final SHOULD-FIX, not fixed:** both are screen-reader announcement issues. Fixing them would need a fourth review round, so they go to the owner list.
  - **STD S1:** "Apply without Undo" takes focus as the warning alert appears. NVDA/JAWS may cut off the warning. Fix: `aria-describedby` from the button to the warning text, or focus the alert container.
  - **STD S2** (pattern predates the delta): the fit status regions mount with their text already in place, and the section is `aria-busy`. Results may not be announced. Fix: one always-mounted `role="status"` whose text changes, and move `aria-busy` off its ancestor.
- **Owner list from N7b:**
  - **Known limitations** (deferred at r1):
    - DC removal runs after the fades and can move fade endpoints off zero.
    - Fades and trim act on the buffer edges, not on the in/out markers.
    - Fit and cleanup run on the main thread.
    - A no-op trim batch still makes a history entry (STD r2 N2).
    - DC removal can push asymmetric audio past ±1 (STD r2 N5).
  - **r3 nice-to-haves:**
    - the history-cap seam test should include the exact cap (32);
    - the F5 test can't tell oldest-first clearing apart from forced clearing;
    - focus lands on the destructive choice (APG prefers the safe one);
    - "Apply fit plan" drops focus after applying (pre-existing pattern);
    - the F5 test allocates more than 128 MiB in jsdom;
    - the `byteLimit` parameter could be marked `@internal`.
  - **Device sheet (N8):** use the checks in `docs/landing/N7b-report.md`:
    - processed and fitted exports;
    - both Undo paths;
    - cannot-fit;
    - reload.
    Add a VoiceOver pass over the two dialogs.

## N7c notes and closeout (2026-12-12)
- **Delivered:** a read-only "Check existing preset" dialog, placed next to "import patch.json" in both instruments. It opens a ZIP or a folder (`webkitdirectory`) and reports Errors, then "Warnings: unverified on device". The status region is always mounted and focus stays inside the dialog.
  - **Pure modules** in `src/utils/presetChecker/`:
    - a bounded in-repo ZIP reader;
    - a WAV/AIFF header scanner that never decodes audio;
    - canonical paths with collision rejection;
    - rule checks.
  - **Tests prove:** no decoder, no AudioContext and no network in the import graph, and input bytes are left unchanged.
- **Discovery (N7c-1):** JSZip 3.10.1 was rejected for untrusted input:
  - `pause()` does not interrupt an inflate already running (2 MiB came out of an entry declared as 1 byte);
  - the central directory is unbounded (513 records under an EOCD that declared 1);
  - duplicate names collapse to the last one.
- **Lead decisions (2026-12-11; owner-visible, reversible):**
  - **ZIP reader:**
    - The EOCD must end exactly at end-of-file, and the central directory must run up to it.
    - Reading stops at the 513th record whatever the EOCD declares.
    - The reader enforces local/central-directory consistency and an overlap sweep.
    - It rejects ZIP64, encrypted, multi-disk and non-stored/deflate entries.
    - Inflation uses `DecompressionStream('deflate-raw')` with ≤64 KiB input chunks. The reader cancels and the writer aborts once total output exceeds 268,435,456 bytes. Worst-case overshoot is one output chunk.
    - The input file is capped at 268,435,456 bytes.
  - **Error vs warning** follows the plan's rule-source clause:
    - Errors: drum >24 regions (export writes at most 24, extras dropped); >2 channels or >192 kHz (safety).
    - Warnings: multisample >24 regions, native rates outside the conversion targets, unknown preset type, unreferenced audio.
  - **Output** is capped at 128 problems, errors kept ahead of warnings, with an exact "and N more" summary.
- **Acceptance limitation for owner sign-off:** browsers expose no symlink metadata for folder input. ZIP symlink records are rejected. Folder input inspects the files the browser provides and trusts the browser's filesystem boundary. The plan text says symlinks are rejected; for folders that cannot be literally enforced.
- **Security reviews:** the Claude Opus 4.8 security reviewer attacked:
  - EOCD forgery;
  - record-count lies;
  - 32-bit overflow and ZIP64 sentinels;
  - overlapping entries;
  - decompression bombs and cancellation;
  - header loops and AIFF 80-bit rates;
  - path tricks;
  - hostile JSON (`__proto__`, nesting).

  It found no crash, hang, bypass or unbounded memory in either round.
- **CI note:** run 48921905964 (on 3212375) failed only in Mobile Chrome, because `packages.microsoft.com` returned 403 during the Playwright apt install. That is infrastructure, not code. The next push's run was fully green.
- **Owner list from N7c:**
  - **STD r1 N3:** the whole declared audio data region is streamed just to verify the bytes are present. This is correct and bounded, but slow for large samples.
  - **STD r2 nice-to-haves:**
    - several marker problems in one region collapse to one;
    - malformed regions (non-object or missing sample) are not keyed per region;
    - index-based React keys in the problem list (safe while the list is static).
  - **Device sheet (N8):** use the checks in `docs/landing/N7c-report.md`: open a real device-exported preset, expecting zero errors, and a known-bad one.

## N8 notes and closeout (2026-12-12)
- **Delivered:** `docs/landing/OWNER-DEVICE-TEST.md`, the owner's on-device sheet. 16 required checks and 7 optional checks, each with ☐P ☐F ☐N. All required checks must pass on the candidate SHA named in the landing PR. The sheet holds no SHAs or paths; the PR binds it to the candidate.
- **Build and review:** drafted and revised by a Claude Sonnet 5.5 subagent (C-SONNET-BUILD) from lead briefs that stated objectives and findings, not wording. Reviewed cold by Codex gpt-6-astra (X-ASTRA-REVIEW), rung 1.
  - r1: 8 should-fixes (wiring, controlled native-rate comparison, processing cases, fit fixtures and size measure, visual appearance and viewports, VoiceOver triggers and focus targets, checker coverage, classification) and 1 nice-to-have (Pass/Fail/Not run recording). All accepted.
  - r2 (final by the stop rule): 3 should-fixes and 1 nice-to-have, all introduced by the r1 revision (silence-padded fade fixture, ambiguous single Undo, no enabled operation in the oversized-Undo trigger plus a loose cap description, baseline preparation steps). Lead verified the cap claim against `projectHistory.ts` (`assets` counts distinct AudioBuffers at 4 bytes per sample per channel plus replaced Files) and the enable rule against `ProcessingDialog.tsx`.
  - r3 (delta-only exception, same precedent as N5bd/N5c/N6/N7b): all four resolved; 7 × 60 × 44,100 × 8 = 148,176,000 > 134,217,728 confirmed.
- **Owner list from N8:**
  - **r3 S1 (not fixed, final round):** in check 6, the DC-removal-only case on the sustained fixture can click at its endpoints whatever the processing does (a zero-mean tone with non-zero endpoints). Judge that case against the untouched copy: fail only if processing adds a click or thump the untouched copy lacks.
  - **r2 limit:** the reviewer could not independently confirm the fit dialog's byte display or its focus targets (fit code was not in the packet). The N7b reviews covered that code.
  - **"One page":** the plan says one page; the sheet is one document of about two printed sides. Lead interpretation; confirm or ask for a cut.

## N9 preparation and landing PR (2026-12-12)
- **Evidence prune and redaction:** Codex (X-SOL-BUILD, then X-SOL-MECH for the fix round) deleted 28 bulky R-N5a evidence files. It kept `R-N5a-report.md` and `R-N5a-round7-failure-log.txt`, and added a "pruned before the landing PR; see commit 11a2296" note wherever the report names a deleted file. It replaced local absolute and per-user temp paths in nine committed docs with `<landing-worktree>`, `~/…` and `<tmp>/<descriptive-prefix>-<random>/`. Lead scans found no remaining matches, including in STATUS.md and GRAPH.md.
- **Reviews:** cold STANDARDS by Claude Opus 5.5, rung 1.
  - r1 0B/4S/5N. S1 (distinct temp dirs collapsed) and S2 (a sentence still claiming the evidence is in the branch) were fixed. S4 (scan STATUS/GRAPH) was checked by the lead: 0 matches. N2 (file count) fixed here.
  - r2 (final) 0B/0S/2N.
- **Owner list from N9 prep:**
  - **r1 S3:** redaction covers the branch tip only. Earlier commits on the public fork still hold the paths and the deleted evidence. Removing them needs a history rewrite (owner OK). The plan's merge is a merge commit into the fork's `main`; nothing goes upstream.
  - **Nice-to-haves:**
    - quoted lines in N3/N4 are no longer verbatim (paths redacted);
    - the scans don't record their patterns;
    - the R-N5a sentence "remain text evidence … (pruned …)" reads awkwardly;
    - numbered `<random-n>` placeholders would separate same-prefix dirs.
- **Coverage note for the PR:** `b669b7c..428eefe` is inherited (PR #1 lineage, not re-reviewed). PR #2's extra Serum commit (`0566700`, head 93efd54) is **not** in the landing: its native-host parts are omitted by plan, and its one browser-side part was void at N3b.

## Device pre-run, N9 fix and owner decisions (2026-12-13)
- **Owner decisions:**
  - history: leave as is;
  - CI additions: after the merge, as a follow-up PR.
- **Delegated to the lead** (the owner said these are beyond their skill level or asked the lead to decide):
  - **RCI accepted**, with one condition: never approve workflow runs on PRs from unknown fork contributors, because PR-event workflows use the PR's own workflow file and could retarget the self-hosted runner. Follow-up: move the runner from the owner's admin macOS account to a dedicated non-admin user. This is lead judgement under delegation, not an independent review: both model families contributed to RCI.
  - Accepted as they are: the N1 recorded assertion deletions, the N7c folder-symlink limitation, the two-sided N8 sheet, and the "Ready"/"Save failed" labels.
- **Device pre-run** (Codex, against candidate 630693d, no repo changes; local evidence outside the repo):
  - fixtures and app-built exports were prepared;
  - checks 7 and 9 (corrected) pass;
  - the desktop parts of 1–6 and 8 pass, including sample-domain checks on all 20 processing cases;
  - all 45 app exports pass Check existing preset with 0 errors.
  - It found **F01/F02**: settings panels clip at 390 px (F02 even at normal text), in both appearances. That fails required check 12.
- **Device sheet errata** (the sheet file is corrected in the post-merge follow-up):
  - Check 9: use 24 × ~40 s of 11.025 kHz mono 16-bit audio. The 44.1 kHz stereo set exceeds the 128 MiB decoded-audio import limit.
  - Check 14, Processing: the "too large to keep in Undo" path can't be reached from the UI (the import limit is at least as strict as the Undo limit, and cleanup replaces only buffers). Test the normal Processing dialog with VoiceOver instead.
  - Check 11: the references come from the dev server, so a production build also shows the offline-ready notice and the native Theme picker.
  - Check 6: judge the DC-only case against the untouched copy.
- **N9 fix:**
  - Codex reflowed the ≤480px settings-disclosure content: stacked labels, full-width selects, slider end labels inside the box, wrapped buttons and headings, stacked envelope controls.
  - It draws keyboard focus rings inside controls (2 px, −5 px; slider thumbs and the envelope switch use enlarged 44 px targets with a −2 px ring), keeps ≥44 px touch targets, and adds `tests/e2e/settings-clipping.spec.ts` (16 cases: bounds, document scroll, focus-visible presence, computed ring contrast ≥3:1, touch targets, closed section).
  - After two failed attempts at the select ring, a Codex Astra diagnosis found Carbon's 70 ms outline transition. The fix is `transition-property: none` plus a scoped `--cds-field-hover` alias for dark focused-hover contrast.
  - Visual baselines unchanged (12/12).
- **N9 fix reviews:** cold STANDARDS by Claude Opus 5.5, rung 1.
  - r1 0B/4S/7N: S1 slider-thumb focus, S2 44 px targets, S3 ring presence and contrast checks in the repo, S4 section coverage and closed state. All fixed, plus N2 and N7.
  - r2 (final) 0B/3S/3N. The lead refuted SF-1 (the envelope switch track was always the constant `INK` text colour, never state-coloured; `ADSREnvelope.tsx`) and SF-2 (FourKnobControl faces are surface-coloured, so the text-coloured ring has label contrast) against the source.
- **Owner list from N9 fix:**
  - **r2 SF-3:** the closed-section check is vacuous for multisample (the body unmounts) and only closes one section.
  - **r2 SF-2 residue:** contrast is checked on the first slider thumb and one switch only.
  - **r2 nice-to-haves:** contrast is computed, not painted pixels; the touch-target check is height-only; the thumb dot position at min/max is not asserted.
  - **r1 nice-to-haves:**
    - the envelope preset button ring overlaps glyphs;
    - the fix keys on viewport width, so 481–700 px with 200% text is not covered;
    - `max-width: 100%` on panel divs could squeeze popovers;
    - SVG text is not measured;
    - the Carbon `:last-of-type` dependency;
    - dark-mode unfocused hover and dark focused-hover above 480 px (pre-existing).
  - **Design note:** the Processing "too large to keep in Undo" dialog is a defensive path the UI can't reach today.

## Owner standing authorization and CI headroom (2026-12-13)
- **Standing authorization (owner, 2026-12-13):** "use what's needed vs stopping to ask me". From now on the lead decides and acts on:
  - `.github`/CI edits the landing needs;
  - visual-baseline updates a legitimate fix requires (with before/after evidence on the PR);
  - any engine or review route, including Cursor/Grok when both families contributed (packet only);
  - extra review or fix rounds and technical sign-offs;
  - the merge, once the owner reports the device sheet passed.
  Each decision is recorded here and on the PR. Only physical-only tasks go to the owner. Fixed rules are unchanged: nothing upstream, no secrets.
- **CI headroom (4627965, owner-approved):** in CI run 49146943291 (PR event on ecae378), the production Chromium e2e step hit its 900 s Playwright global timeout: 309 passed, 0 failed, 7 not run. The push run on the same SHA took 12.3 min, and the previous candidate took 13.1 min; the new settings-clipping spec adds about 100 s. Changes: `quality-and-chromium` job timeout 30 → 40 min; step `--global-timeout` 900000 → 1200000; step timeout 18 → 23 min. Review: the owner approved the exact values; the lead verified the 3-line diff.
- **Device re-verification on ecae378:** F01/F02 are fixed. All 45 regenerated app exports are byte-identical to the prepared ones, so the owner's `ready-to-copy` folders stay valid. Reruns of 9, 11, 12, 14 (desktop), 16, 20 and 22 pass; visual suite 12/12.
