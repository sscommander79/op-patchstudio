# Studio next: status

- 2026-12-23: plan v1 written. Base `57f0fe8` (landing candidate, PR #3, untouched). Integration branch `harness/studio-next`.
- Owner instruction: "Go but I would like you to use a loop engineered method to one shot all of this work to the best of your ability." Standing authorization applies: decide and act, no questions except physical-only tasks.
- Claude builds, because the owner wants to use expiring Claude credits. Codex reviews.
- Route source: the Claude copy of `harness-lite` (5.6 / 6.3 pins, 2026-12-21). The installed Codex copy is older and doesn't match it; reported to the owner, not changed.
- T3 lists no `fastMode` option for `claude-opus-5-6`. The C-OPUS-JUDGE route asks for `fastMode: false`. Builds request `{effort: high}` and this deviation is recorded here.

## Next step

Follow the wave table in `GRAPH.md`. Wave 1 is S1, X2, F1 and P1 in parallel, each with `isolation: "worktree"`; X1 is wave 2.

- Plan review: r1 SPEC 6/8/0, STANDARDS 7/10/0; r2 SPEC 1/5/0, STANDARDS 2/5/1 (blocker/should-fix/nice), rung 1, `gpt-6.3-astra`. r3 SPEC 1/2/0, STANDARDS 2/2/0. All accepted. r3 and the r4 delta use the owner's standing authorization. No r3 blocker concerned a wave 1 build, so wave 1 started while r4 checked the v4 delta. r4 SPEC 0/2/0, STANDARDS 1/1/1, all accepted in v5: the silence outcome is now its own node (Q0), G0 and Q0 cannot be dropped, and corrections to a saved preset can follow each other. The running S1 build already makes that outcome its separate first commit, so its brief still holds. r5 SPEC 0/0/0, STANDARDS 0/0/1: plan v5 (`5da9cbd`, manifest `8958454e`) is accepted and frozen.
- For the F3 brief (r5 nice-to-have): stored presets carry only timestamps, so an outside edit in the same millisecond must still be refused. Test it with the clock held constant.
- Baseline at `f2ea66f`: `npm run check` exit 0, 1,834 unit tests.

| Node | State | Branch | Integration and repair commits | Preceding green SHA | Reviews | Gates |
|---|---|---|---|---|---|---|
| Plan | accepted (v5) | harness/studio-next | | | r5 clean | |
| G0 | integrated, gates running | harness/next-g0 | 3fcbd4b | 57f0fe8 (landing candidate) | r1 SPEC 0/0/0, STANDARDS 0/0/0 (manifest 3992e9a4) | builder: check + recording 6/6 |
| Q0 | building (S1 thread) | harness/next-q0 | | | | |
| S1 | building | harness/next-s1 | | | | |
| X2 | building | harness/next-x2 | | | | |
| F1 | building | harness/next-f1 | | | | |
| P1 | building | harness/next-p1 | | | | |
| X1 | waiting | | | | | |
| S2 | waiting | | | | | |
| F2 | waiting | | | | | |
| F3 | waiting | | | | | |
| Z | waiting | | | | | |
