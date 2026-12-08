# Studio landing — status

Plan: `GRAPH.md`. Updated by the lead as nodes complete.

| ID | State | Commit | Review (rung) | Notes |
|---|---|---|---|---|
| N0 | done | 428eefe | — | worktree `harness/studio-landing`; archive tags created |
| N0b | done | tags on origin | n/a — no artifact; verified mechanically | `git ls-remote` + fresh-clone checkout: serum-reviewed→93efd54, drum-foundation→428eefe, studio-upgrade→2fd3129, main-pre-landing→b669b7c |
| N2 | building | — | — | Codex X-SOL-BUILD |
| plan | **approved** | GRAPH v6 sha256 6b547867… | cycle 1: v1 r1 SPEC 1B/4S, STD 6B/1S; v2 r2 SPEC 2B/2S, STD 3B/4S → owner started cycle 2. Cycle 2: v3 r1 SPEC 1B/1S, STD 1B/4S; v4 r2 0B (2S+2S); v5 r3 0B (1S+3S); **v6 r4 SPEC 0/0/0, STD 0B/1S** (rung 1, codex gpt-6-astra) | final manifest 16f09b29… |

## Baseline chromium e2e at 428eefe (2026-12-07, local, PLAYWRIGHT_PRODUCTION=1, line reporter)
178 failed · 96 passed · 6 skipped (280 total, 25.1 min). Failed list: `baseline-e2e-428eefe-failed.txt`.
Largest failing specs: exhaustive-surfaces 28, ux-journeys 17, large-text-controls 16, file-entry-audit 10, export-workflow 10.

## Operating rules added after plan approval (dispositions, not plan edits)

- **Spanning CI failures (STANDARDS c2r4 SHOULD-FIX, accepted):** blame follows the change that caused the failure, excluding N2's mechanical formatting. "Earliest" means execution order and is used for counting. A repair may touch the combined files of all contributing nodes and is reviewed at the strictest of their tiers. A failure that can't be attributed goes to the owner.
- **N2 comparison key:** e2e outcomes are compared by spec file + full test title (line numbers change when files are formatted).
