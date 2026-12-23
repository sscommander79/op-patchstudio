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

- For P1 (owns `patchGeneration.ts`): F1 reports that exporting at another sample rate rounds loop points again and can worsen a join (worst above about 1 kHz at 44.1 kHz). Follow-up after both are integrated.

- Follow-up: X2's builder found `export-workflow.spec.ts` "resample NaN" failing in local Firefox on the base commit too (0.50033 instead of 0.5). Not caused by this run; look at it in Z.

- **Deviation from the stop rule (X2, 2026-12-23).** The plan says to drop a node whose third review still has a blocker. X2 r3 had blockers and gets one extra round instead, under the owner's standing authorization for extra review and fix rounds. Reason: the r3 blockers are local and separate (a failure message without a name, a card that expires early, records that contradict their own file, leaving through the browser's back-forward cache); the r2 fault, messages and queue disagreeing by design, did not come back. This is the last one: a blocker in r4 drops X2.
- **Second deviation (X2, 2026-12-23).** r4 found two blockers, the same two on both axes, and by the line above X2 should be dropped. It is not, under the standing authorization for extra rounds: both are a few lines in `floatSource.ts` (contradictory legacy records; a header read that fails once), and the export queue, the larger half, had none. The end is now fixed differently: if r5 has a blocker in the bit-depth part, that part returns to the base behaviour and only the queue is kept; a blocker in the queue drops X2.
- Declined (X2 r4, both axes): one header read per sample for a source shared inside an imported archive; at most 64 KiB from memory, and `projectArchive.ts` is out of scope. The STANDARDS request for a real back-forward-cache test stays on the owner's check list.
- **Deviation from the stop rule (P1, 2026-12-23).** P1 r3 has one real blocker, on both axes: a press on "Apply without Undo" that begins during its half-second delay and ends after it still counts. It is a few lines in one component, so P1 gets one extra round, under the same standing authorization. A blocker in r4 drops P1.
- **Lead error (P1 r3 brief).** The brief said cleanup and Fit apply only to "the exact project they were computed from". The plan asks for the sources to be validated. SPEC reported a blocker on that sentence (a rename during cleanup does not refuse the result); not accepted, brief corrected for r4.
- Not accepted (P1 r3): an empty pad filled by a direct drop after it was emptied during loading (SPEC blocker) is the same at the base, so it is a follow-up for Z; one sample posted after a refusal before its export stops costs a copy, never a wrong result; Fit failures stay an alert, as at the base.
- **Deviation from the stop rule (F1, 2026-12-23).** F1 r3 also ended with blockers and gets the same single extra round, under the same standing authorization. Two of the three are local (the crossfade preview clicks, which is older code; Play pressed while Play loop is starting). The third is in the scoring itself: a quiet high partial can excuse a phase jump of the loud fundamental (reproduced by the lead: 0.133, accepted, against 0.240 without the partial; limit 0.15). It is a constructed sound and one term of the measure, so it is fixed rather than dropped; the 43 recordings are measured again. A blocker in r4 drops F1.
- Lead decision (X2): a plain 16-bit header does not lower a deeper saved depth. Such a file cannot be told apart from the 16-bit copies that older versions stored, and this is today's behaviour.

- Q0 r2 (lead error): the review brief said a silent capture that reaches its length limit counts as "completed, silent". The plan and the builder's instructions say the opposite: it never finished, so it is `incomplete`, like an audible one. The code follows the plan. Brief corrected, both axes reviewed again on the same code.
- Lead decision (P1): the worker sends no progress messages; its reply deadline stays, but only counts time the page is really running. The margin is about 80 times the measured desktop time for large files.

- Q0 r3 should-fixes, open and why: (1) an old "input denied" message from manual recording stays when automatic recording starts; (2) Stop while the permission question is unanswered does not end the run until it is answered; (3) no outcome assertion for an audible take at the length limit. None gives a wrong recording. All three are in files S1 is changing, so they go into S1's last fix; if S1 is dropped, they go to Z.

- Lead decision (X2): two base assertions in `sourceExportReview.test.ts` change, because they describe how the old code read files and block two accepted findings. "A 32-bit float record is not read at all" becomes "only bounded parts are read"; "a crossing `fmt` chunk causes one full read" becomes "never a full read". The results they check stay the same.

| Node | State | Branch | Integration and repair commits | Preceding green SHA | Reviews | Gates |
|---|---|---|---|---|---|---|
| Plan | accepted (v5) | harness/studio-next | | | r5 clean | |
| G0 | done | harness/next-g0 | 3fcbd4b | 57f0fe8 (landing candidate) | r1 SPEC 0/0/0, STANDARDS 0/0/0 (manifest 3992e9a4) | G-wave green on 52b0cb3: check (1,834), Chromium 433 (6 skipped, all 6 passed in the recording and stem suites), storage 5, dev-origin 1, recording 6, stem 1; G-ci green (run 51389425107) |
| Q0 | done | harness/next-q0 | d0967c1 | 3fcbd4b (G0, green as 52b0cb3) | r1 SPEC 0/1/0, STANDARDS 0/2/0 (manifest 646730be), all accepted; r2 SPEC 1/0/0 on a wrong sentence in the lead's brief, STANDARDS cancelled; r3 SPEC 0/2/0, STANDARDS 0/3/0 (manifest 47ec20c7), no blocker | G-wave green on d0967c1: check (1,851), Chromium 433 (6 skipped, all 6 passed in the recording and stem suites), storage 5, dev-origin 1, recording 6, stem 1; CI green on 99622a4 (run 51414416110) |
| S1 | last fix after the diagnosis (from 30871dd, base Q0 f8803ea) | harness/next-s1 | | | r1 SPEC 4/4/0, STANDARDS 3/4/0 (manifest 0c6028cc), accepted except one: clipped takes stay selectable by hand, as today; r2 SPEC 4/2/0, STANDARDS 4/3/0 (manifest d08aff3d) | builder: check 1,952; recording 7, 0 skipped; real plugins: Serum 1.80-1.81 s, Pigments 4.90-5.76 s, no warnings |
| X2 | small fix round after r4 running (from 7606c4b) | harness/next-x2 | | | r1 SPEC 1/2/0, STANDARDS 2/2/0; r2 SPEC 2/2/0, STANDARDS 0/4/0; r3 SPEC 4/4/0, STANDARDS 3/5/0 (manifest 522c74d2); all accepted except the 16-bit rule (lead decision); r4 SPEC 2/5/0, STANDARDS 2/5/0 (manifest 9fe76f8d), all accepted except the two noted above | builder on 7606c4b: check 2,035; queue spec 55/55 in five browsers; other library and export specs 154 passed, 1 known base failure; wider specs on f213581: 614 passed, 39 failed (the known base failures by name), 2 skipped |
| F1 | extra fix round running (from dde35e8) | harness/next-f1 | | | r1 SPEC 2/2/0 (voluntary), STANDARDS 2/4/0; r2 SPEC 1/2/0, STANDARDS 1/4/0; all accepted; r3 SPEC 3/1/0, STANDARDS 1/3/0 (manifest 664f96df), all accepted | builder: check 1,950; loop-finder spec 30/30 in five browsers; six nearby specs 54; 36 of 43 recordings get a loop (34 before), none lost; played output checked across 4 joins |
| P1 | small extra fix round running (from 5f2ff6a) | harness/next-p1 | | | r1 SPEC 3/2/0, STANDARDS 3/2/0 (manifest 4e3fd372), same three blockers, all accepted; r2 SPEC 1/5/0, STANDARDS 1/4/0 (manifest 9a96809b); r3 SPEC 3/2/0, STANDARDS 1/5/0 (manifest 03e16eb6), one shared blocker accepted, the rest as noted above | builder on 5f2ff6a: check 2,000; sixteen specs 101 passed, 0 skipped; background-processing in five browsers 18 passed, 2 skipped (WebKit offline); longest cleanup task 1,163-1,316 ms before, at most 118 ms after; autosave after it still 239-277 ms, as before; 125 golden audio digests unchanged |
| X1 | waiting | | | | | |
| S2 | waiting | | | | | |
| F2 | waiting | | | | | |
| F3 | waiting | | | | | |
| Z | waiting | | | | | |
