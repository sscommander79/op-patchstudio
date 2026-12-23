# Studio next: status

- 2026-12-23: plan v1 written. Base `57f0fe8` (landing candidate, PR #3, untouched). Integration branch `harness/studio-next`.
- Owner instruction: "Go but I would like you to use a loop engineered method to one shot all of this work to the best of your ability." Standing authorization applies: decide and act, no questions except physical-only tasks.
- Claude builds, because the owner wants to use expiring Claude credits. Codex reviews.
- Route source: the Claude copy of `harness-lite` (5.6 / 6.3 pins, 2026-12-21). The installed Codex copy is older and doesn't match it; reported to the owner, not changed.
- T3 lists no `fastMode` option for `claude-opus-5-6`. The C-OPUS-JUDGE route asks for `fastMode: false`. Builds request `{effort: high}` and this deviation is recorded here.

## Next step

1. Copy `GRAPH.md` and `STATUS.md` into `docs/studio-next/` on `harness/studio-next`, commit.
2. Plan review: two separate cold Codex reviews (SPEC, STANDARDS), X-ASTRA-REVIEW. Fix, at most two rounds.
3. Wave 1: S1, X1, X2, F1 in parallel, `isolation: "worktree"`.

| Node | State | Branch | Commits | Reviews | Gates |
|---|---|---|---|---|---|
| Plan | review next | harness/studio-next | | | |
| S1 | waiting | | | | |
| X1 | waiting | | | | |
| X2 | waiting | | | | |
| F1 | waiting | | | | |
| S2 | waiting | | | | |
| P1 | waiting | | | | |
| F2 | waiting | | | | |
| F3 | waiting | | | | |
| Z | waiting | | | | |
