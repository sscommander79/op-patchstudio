# N5(c) native sample rate implementation report

Assigned base: `9c6c437bb3eba909858753f4ad99113f724b9c6d`, branch `harness/studio-landing` in the assigned landing worktree.

## Current disposition

Step 0 PASS: Chromium, Firefox, WebKit, Mobile Chrome and Mobile Safari each passed (5 passed, 0 failed, 0 flaky; retries 0; 7.1 seconds). No native-rate product implementation or acceptance is claimed.

The prerequisite probe is in `tests/e2e/file-entry-audit.spec.ts`, already selected by `.github/workflows/quality.yml` for Firefox, WebKit, Mobile Chrome and Mobile Safari; Chromium runs the full production suite. Thus it runs on every CI browser profile without changing the workflow. The probe creates a real 48 kHz AudioContext, asserts its declared rate, creates a 44.1 kHz OfflineAudioContext and asserts its declared rate. Construction errors fail the test; there are no skips or browser exceptions.

No existing assertion has changed. The prerequisite is an environment capability test, not a product red/fix pair. Product items will use failing-test commits followed by fix commits if step 0 passes.

Review, integration, STATUS/GRAPH and vault updates remain lead-owned. No push, snapshot, `.github/` or output commit is authorized.

Step-0 evidence: fresh build `/tmp/n5c-step0-build.log`; probe `/tmp/n5c-step0-probe.log` and `/tmp/n5c-step0-results.json`. Load before the run: 5.67 / 4.46 / 9.43. Full `output/playwright/` backup and restore verified every one of 62 file SHA256 hashes, receipt `/tmp/n5c-step0-output-custody.json`. No original file was lost or changed.

The required Max reference lookup was attempted before DSP work. It returned an irrelevant object-database error ("The object(s) ['specific'] do not appear"); no DSP claim relies on that result.

## Group 1: native decoder and factory

Red commit `e1d14de`: new suite failed because the required native decoder module did not exist (`/tmp/n5c-g1-red.log`; one failed suite, no tests collected). After implementation the seven new cases pass (`/tmp/n5c-g1-green2.log`). Existing source/PCM/context suites plus the new suite pass **222/222 in 7 files** (`/tmp/n5c-g1-regression2.log`).

Decoder choice: own PCM decoder for WAV integer 8/16/24/32, float32/64 and AIFF/AIFC uncompressed PCM/float, preserving signedness, endian order, sound displacement and header rate. Encodings requiring a browser use an OfflineAudioContext at the parsed header rate, and its creation and returned decoded rate are checked. The injectable boundary accepts bytes and a parsed header and returns planar Float32 channel data plus a rate. Parsing happens before allocating buffers. No header-rate frame array is relabelled with the device rate.

Fixture corrections (no existing behavior assertions removed or weakened): three old AIFF metadata fixtures had no SSND audio and two had overlapping MARK/INST chunks. They now contain 44,100 valid PCM frames and correctly padded Pascal marker strings; every original metadata/note/loop assertion remains. The suite resets its queued decoder mock per test because own PCM parsing correctly bypasses it. The newly introduced AIFF fixture now seeds exact signed PCM values rather than assuming encoder rounding; the exact `[-0.75,-0.25,0.25,0.75]` assertion is unchanged. The newly introduced WAV frame/pitch/identity checks now locate the data chunk instead of treating a metadata chunk at byte 36 as audio; frames/rate/pitch/1-LSB thresholds are unchanged.
