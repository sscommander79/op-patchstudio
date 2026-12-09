# N5(c) native sample rate implementation report

Assigned base: `9c6c437bb3eba909858753f4ad99113f724b9c6d`, branch `harness/studio-landing`, assigned landing worktree. Resume began at `e8f6b50`, preserving all partial source work and the unrelated `output/playwright/opxy-light-20260930/`.

## Disposition

N5(c) implementation is finished and all assigned verification runs are complete. Local check, formatting, full production Chromium and visual gates pass. The expanded five-profile gate retains exactly one lead-dispositioned pre-existing Firefox failure, so it is explicitly not claimed fully green. Ready for lead-owned cold SPEC/STANDARDS reviews. The prior TS1294 STOP was accepted and resolved by the lead: `NativeRateDecodeError` now declares `readonly sourceRate: number` as a field and takes a plain constructor parameter. Resume typecheck passed before continuation. The failed mechanical string replacement from the prior run was not treated as a genuine root-cause fix; the failure counter restarted as directed.

One known Firefox N5(b) browser-resampler failure is accepted by the lead as pre-existing and outside N5(c), detailed below. It remains a real failure in matrix totals, with no skip, annotation, source calibration or relaxed assertion. Cold SPEC/STANDARDS review, integration, STATUS/GRAPH and vault updates remain lead-owned. No push or device acceptance is claimed.

## Acceptance and implementation

- Supported WAV PCM8/16/24, WAV float32, AIFF and AIFC imports take the source rate from the parsed header. The shared boundary receives bytes plus that header and returns planar channels at the header rate. Own PCM/float decoding preserves signedness, endianness and sound displacement. Other encodings use a header-rate OfflineAudioContext and verify both its rate and the decoded result. Allocation and dimensions are checked before accepting audio.
- The one injectable `audioContextManager` factory owns live/offline construction. Tests inject and assert a 48 kHz playback context before import. Real browsers use the production decoder; e2e replaces context construction to request a real 48 kHz device context and asserts its actual rate before import.
- Native allocation/context/decoder failure or returned-rate mismatch produces an explicit resample offer. The review provider and fallback upload hook share an owned consent dialog with **Import resampled** and **Cancel**. No fallback decode or import commit happens before consent. Direct-pad auto-commit cannot bypass it. Accepted fallback still enters the normal import review. Cancel and Escape import nothing.
- Every accepted fallback stores original header rate, decoded-buffer rate and a resampled marker. Session, library and archive round trips preserve them. Legacy OPAS/JSON buffers remain at their stored rate; a mismatch is derived without rewriting the header rate, marker or saved audio.
- Sample focus (both drum editor forms and multisample), table badges, audio controls and export preflight retain the notice, showing both rates and a re-import hint. The sample-rate “original” option is disabled and explained for marked fallbacks and derived legacy mismatches. Explicit conversion to the original header rate remains selectable. Export refuses a missing explicit target for these samples.
- Float32 sources retain N5(b)'s PCM24 policy and persistent preflight warning. Its real-browser non-finite injection now writes the same controlled channel values at the native decoder's AudioBuffer-write boundary. Every existing numeric assertion remains unchanged.
- The new native/fallback e2e tests live in `file-entry-audit.spec.ts`, already in the CI functional list for all five profiles. `.github/workflows/quality.yml` was read and not edited.

Product source candidate: `fbef885`; final code/test candidate: `67d4177` (the only later changes are the two approved browser expected-value calculations). Final changed code/test set: 53 files, manifest SHA256 `4e797e0731ded5f975fbf15e9174407b7ec24e3454d8d8e03217459f36c9c88b`. Report-only commits do not change this source/test set.

## Test-first groups and commits

| Group | Red evidence | Green evidence / fix |
| --- | --- | --- |
| Step 0: real 48 kHz live / 44.1 kHz offline prerequisite | Environment probe, not a product red/fix pair; `75c443f` | 5 passed, 0 failed, 0 flaky, all profiles |
| 1: source-rate decoder/factory and native identity export | `e1d14de`: missing native module, failed suite | `02f9ee8`: 7 native cases; affected regressions 222 passed in 7 files |
| 2: explicit fallback, rates, persistence and export policy | `57ac045`: 9 failed, 0 passed | `0c83885`: 16 passed across native/fallback suites; approved new-test call correction below |
| 3: provider/hook consent and original-rate controls | `09d0515`: provider/control run 4 failed / 21 passed; fallback-hook run 2 failed | `1105ab1`: 32 passed in 4 files |
| 4: compatibility/context routing and persistent sample notices | `545f14b`: 9 failed / 23 passed | `f6d0aa7`: 32 passed in 4 files; affected decoder/storage/capture/library regressions 223 passed in 11 files |
| FIFO regression discovered by full check | Named existing test **keeps request order when the first decode finishes after the second** fails before fix. `b6b6a71` adds **releases a cancelled decode queue position without importing or reporting an error**; red 2 failed / 9 passed | `0b3c82f`: queue/consent/preflight/fallback suites 29 passed. Reserve queue position before decoding/consent; null cancellation releases it without import/error |
| Native/fallback production-browser verification; N5(b) injection adaptation | Decoder/policy/consent already covered by the red/fix groups above | `d7fd027`; native and fallback browser tests pass on all five profiles; legacy target-0 block checks strengthened |
| Approved header-derived browser expectations | First full Chromium: 2 failures / 287 passed / 6 existing skipped; named tests and exact old/new below | `67d4177`: corrected loop-editor + slicing specs **45 passed on all five profiles**, 0 failed/flaky |
| Consent Escape ownership | `6a89917`: **requires resample consent before a direct-pad escape**, 1 failed / 21 passed | `fbef885`: 22 passed. Suspend the hidden import dialog's ownership while consent is active |

Group 4's first green attempt exposed two newly introduced test/setup issues: cross-realm ArrayBuffer constructor matching, and a same-rate file conversion needlessly entering offline rendering. The test now checks all input bytes exactly (not just their constructor); same-rate conversion writes the decoded PCM directly. A mechanical context-routing edit also removed the preview's generation token declaration; it was restored and the affected library tests and typecheck passed. No repeat-after-genuine-fix stop threshold was reached.

## Fixture, call and assertion dispositions

All changes below retain the original numerical acceptance thresholds and existing behavioral assertions. No test was removed, skipped or weakened. The lead explicitly approved the AIFF repairs and legacy preflight fixture corrections.

### Existing AIFF fixtures — old and new

| Fixture | Old | New |
| --- | --- | --- |
| `should read AIF metadata` | 300-byte buffer, no SSND; MARK size 28; second marker offsets 65/67/71/72; INST at 74 overlapped the marker string | `88200 + 126` bytes; MARK size 36; second marker offsets 66/68/72/73 with Pascal padding; INST at 82; SSND at 110, size 88208; 44100 mono PCM16 frames; FORM size = byteLength − 8 |
| `should handle AIF files without INST chunk` | 100-byte metadata-only buffer | `88200 + 54` bytes; SSND at 38, size 88208, 44100 PCM16 frames; FORM size = byteLength − 8 |
| `should handle AIF files with MARK chunk` | 200-byte buffer, no SSND; MARK size 20; second marker offsets 65/67/71/72 | `88200 + 98` bytes; MARK size 36; second marker offsets 66/68/72/73 with Pascal padding; SSND at 82, size 88208, 44100 PCM16 frames; FORM size = byteLength − 8 |
| Queued browser mock setup | `vi.clearAllMocks()` left unused one-shot decoder outcomes queued when own PCM decoding bypassed it | Add `mockAudioContext.decodeAudioData.mockReset()` before the same default mock setup |

Every original root-note, metadata and loop assertion is unchanged. The exact source diff is included at the end for every moved fixture field.

### Existing preflight tests — each approved changed line

| Location | Old | New |
| --- | --- | --- |
| First title | `matches preserve-rate conversion fallback and keep-channel writer semantics` | `matches explicit conversion of a legacy mismatch and keep-channel writer semantics` |
| First fixture | `sampleRate: 0` | `sampleRate: 44100` |
| First keep-channel subcase | `drumSettings: { ...drumState.drumSettings, channels: 2 }` | `drumSettings: { ...drumState.drumSettings, sampleRate: 48000, channels: 2 }` |
| Second title | `matches the actual preserve-rate mono export bytes used by preflight` | `matches explicit legacy-mismatch mono export bytes used by preflight` |
| Second fixture | `sampleRate: 0` | `sampleRate: 44100` |
| Second generator call | `generateDrumPatch(state, 'Fallback', undefined, 16, 'mono', 'wav')` | `generateDrumPatch(state, 'Fallback', 44100, 16, 'mono', 'wav')` |

No other edits were made to those tests. All format-summary, `44 + 44_100 * 2`, `44 + 48_000 * 2`, channel, header-rate and audio-data assertions keep their original expected values. This replaces a silent legacy-mismatch conversion with the explicit target required by N5(c).

Target-0 rejection and warnings remain covered by:

- **requires an explicit fallback export rate and exports frames, duration and pitch correctly**: generator rejects target 0, then explicit 48000 succeeds with 48000 frames, 48000 Hz, one second, and pitch within 0.5%.
- **keeps the fallback notice and separate rates after session/archive/library reload**: each warns with both rates and rejects missing explicit targets in preflight.
- **derives legacy mismatch without rewriting saved data or a matching sample**: warns for the legacy mismatch, preflight blocks target 0, generator rejects it, saved metadata stays identical, and matching rates do not produce a fallback warning.

The sine fixture was extracted unchanged to `src/test/fixtures/nativeRateAudio.ts` in `57ac045`, then reused in unit and browser cases.

### Existing browser header-versus-device expectations — lead approved

The first full production Chromium run had **287 passed, 2 failed, 6 pre-existing skipped, 0 flaky**. Both failures compared native frame counts against an independently device-resampled decode. The lead approved replacing only those expected-dimension calculations with fixture-header values, retaining all assertions and downstream flows:

- **drum table opens the same frame editor and Cancel preserves its markers**, `loop-editor.spec.ts`: old expected frames were `new AudioContext().decodeAudioData(...).length` (4410 in this run); new expected frames are `chunk(fixture, 'data').size / fixture.readUInt16LE(32)` (4800). Both `Playback end frames` assertions, start-marker assertions and Cancel/reopen behavior are unchanged. No 48 kHz UI assertion was added because this dialog does not expose a source-rate label.
- **slice source, live clock mark, apply, export, undo, and portable provenance round trip**, `slicing.spec.ts`: old `decoded.frames` / `decoded.sampleRate` came from the device decoder (44099 / 44100 in this run); new values come from WAV data-size / block-align and the header sample-rate field (48000 / 48000). Every frame/rate/duration assertion and the later live-clock, export, Undo/Redo and archive/provenance checks are unchanged. The fixture is the independent oracle, never the editor value.

Exact old/new changed lines:

```diff
diff --git a/tests/e2e/loop-editor.spec.ts b/tests/e2e/loop-editor.spec.ts
index f00dbb4..29df079 100644
--- a/tests/e2e/loop-editor.spec.ts
+++ b/tests/e2e/loop-editor.spec.ts
@@ -198,17 +198,9 @@ test('drum table opens the same frame editor and Cancel preserves its markers',
   await page.getByRole('button', { name: 'Table', exact: true }).click();
   let dialog = await openEditor(page);
   await expect(dialog.getByLabel('Playback start frames')).toHaveValue('0');
-  const decodedFrames = await page.evaluate(
-    async (bytes) => {
-      const context = new AudioContext();
-      try {
-        return (await context.decodeAudioData(Uint8Array.from(bytes).buffer)).length;
-      } finally {
-        await context.close();
-      }
-    },
-    Array.from(wavFixture48k('drum.wav').buffer),
-  );
+  // Source dimensions come from the fixture header, independently of device-rate decoding.
+  const fixture = wavFixture48k('drum.wav').buffer;
+  const decodedFrames = chunk(fixture, 'data').size / fixture.readUInt16LE(32);
   await expect(dialog.getByLabel('Playback end frames')).toHaveValue(String(decodedFrames));
   await dialog.getByLabel('Playback start frames').fill('480');
   await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
diff --git a/tests/e2e/slicing.spec.ts b/tests/e2e/slicing.spec.ts
index a190e5e..78461da 100644
--- a/tests/e2e/slicing.spec.ts
+++ b/tests/e2e/slicing.spec.ts
@@ -316,17 +316,12 @@ test('slice source, live clock mark, apply, export, undo, and portable provenanc
   await dialog.getByText('Detailed timing', { exact: true }).click();
   await dialog.getByRole('button', { name: 'Reset to full source' }).click();
   const sourceFrames = Number(await dialog.getByLabel('Sound 1 End frame').inputValue());
-  // Browser decoding may resample the 48 kHz file to its output-device rate.
-  // Independently decode the same bytes, rather than trusting the editor value.
-  const decoded = await page.evaluate(async (bytes) => {
-    const context = new AudioContext();
-    try {
-      const buffer = await context.decodeAudioData(Uint8Array.from(bytes).buffer);
-      return { frames: buffer.length, sampleRate: buffer.sampleRate };
-    } finally {
-      await context.close();
-    }
-  }, Array.from(transientWav().buffer));
+  // Source dimensions come from the file header, not a device-rate browser decode.
+  const fixture = transientWav().buffer;
+  const decoded = {
+    frames: fixture.readUInt32LE(40) / fixture.readUInt16LE(32),
+    sampleRate: fixture.readUInt32LE(24),
+  };
   expect(sourceFrames).toBe(decoded.frames);
   if (decoded.sampleRate === 48_000) expect(sourceFrames).toBe(48_000);
   expect(Math.abs(sourceFrames - decoded.sampleRate)).toBeLessThanOrEqual(1);
```

### Newly introduced N5(c) tests and browser injection

| Change | Old | New / invariant |
| --- | --- | --- |
| New fallback export driver (lead approved) | `generateDrumPatch(state, 'Fallback')` despite fixture setting 48000 | `generateDrumPatch(state, 'Fallback', 48000)`; frame/rate/duration/pitch expectations unchanged |
| New AIFF fixture encoder options | Numeric `16` argument | `{ bitDepth: 16 }`, matching encoder API; signed sample assertion unchanged |
| New AIFF exact signed fixture | Relied on encoder rounding | Seed exact PCM integers `[-24576,-8192,8192,24576]`; unchanged decoded expectation `[-0.75,-0.25,0.25,0.75]` |
| New native WAV identity test data offset | Assumed byte 36 was the data chunk | Locate the actual `data` chunk after metadata; unchanged 44100 frames/rate, 0.5% pitch and 1-LSB thresholds |
| New compatibility route test bytes | `expect.any(ArrayBuffer)` failed on Node-Blob/jsdom realm identity | Check `Uint8Array` equality for every input byte plus the same parsed header; no constructor-only proxy |
| N5(b) real-browser injection | Override `BaseAudioContext.decodeAudioData`; return a controlled 4410-frame/44100-Hz mono AudioBuffer | Override `AudioBuffer.copyToChannel` for exactly 4410 frames/44100 Hz/channel 0; copy the same controlled values into the native decoder output buffer |

The N5(b) injection still supplies 2 then 1 with Infinity at frame 64 for normalization, or 0.5 with NaN at frame 64 for resampling. The exporter, sanitiser, offline renderer and encoder remain production code. All header, frame, level, window-audibility and precision assertions are unchanged.

## Final decode/context site inventory

| Site | Final route / rate policy |
| --- | --- |
| `audioContext.ts` | Only production live/offline constructors; injectable managed and owned creation |
| `nativeAudioDecoder.ts`, supported PCM/float | Shared bytes + parsed header → planar data → verified header-rate AudioBuffer; no device-rate relabel |
| `nativeAudioDecoder.ts`, browser encoding | Factory-created header-rate offline decode; reject context/returned-rate mismatch; only explicitly consented fallback uses managed device decode and marker |
| `audio.ts`, WAV metadata/import | Parse header/metadata before shared native boundary |
| `audio.ts`, `resampleAudio(file)` | Read source metadata/native decode first; same-rate writes PCM directly; requested conversion uses managed offline processing |
| `audio.ts`, normalize/cut/convert | Managed live/offline factory; explicit target rate, source frame counts preserved until conversion |
| `audioFormats.ts`, AIFF/AIFC | Shared native boundary; raw header rate authoritative; own parser handles PCM8 signedness and AIFC endian order |
| `audioFormats.ts`, MP3/M4A/OGG/FLAC | Managed browser decoder; no invented source-header rate for formats outside the named acceptance set |
| `audioImport.ts` and `AudioImportProvider.tsx` | Native preparation; retained offers; consent before fallback; ownership/abort/generation checks; no direct-pad consent bypass |
| `useFileUpload.ts` | Same explicit consent UI in both instruments; reserves multisample FIFO position before decode and releases cancellations |
| `storedAudio.ts`, OPAS and legacy JSON | Restore original planar frames at saved buffer rate; no resampling or stored-data rewrite |
| `storedAudio.ts`, legacy WAV/AIFF/AIFC source containers | Detect source header and use shared native decoder |
| `storedAudio.ts`, other legacy containers | Caller context or factory-created owned context; owned contexts closed in finally |
| `audioBufferConversion.ts` | Explicit export/processing resampling through factory offline context |
| `sessionStorageIndexedDB.ts`, compatibility bytes | `decodeStoredAudio` → native source route; normal sessions use projectSerialization/storedAudio |
| `sessionStorage.ts`, compatibility base64 | Same stored/native route; no directly constructed context or leaked legacy context |
| `libraryUtils.ts`, `projectSerialization.ts`, archive | Preserve original and decoded rates/marker; stored PCM kept unchanged; legacy mismatch derived |
| `useLibraryPreview.ts` | Factory-owned context, closed by existing voice lifecycle; preview may run at device rate because playback is not source admission |
| `RecordingModal.tsx` | Factory for capture, guided capture and preview; capture uses requested/device rate, preview device rate; recorded rate is capture buffer rate |
| `StemRecordingModal.tsx` | Factory for capture and take playback; requested/device capture rate and take playback rate are deliberate |
| `recordingApplication.ts` | No file decoding or context constructor; stores both rates from the captured buffer consistently |
| `AppContext.tsx` | Direct/batch/unassigned/restore routes propagate original rate, decoded rate and marker without relabeling audio |
| Focus workspaces / table badges / `AudioFormatControls.tsx` | Persistent fallback/legacy notice, explicit-rate policy and re-import hint |
| Export planning/generation/preflight | Both fallback marker and legacy mismatch require explicit export target; preflight keeps warning on every export |

Final source search found direct `new AudioContext` / `new OfflineAudioContext` only in the factory's defaults. Remaining `decodeAudioData` sites are the verified native browser path, consented fallback, managed compressed-format import and managed/owned unsupported legacy decoding.

## Known Firefox failure — lead accepted, outside N5(c)

Test: **decoded non-finite audio stays audible through real browser processing: resample NaN**, `export-workflow.spec.ts`, Firefox only. The unchanged `expect(value(1500)).toBeCloseTo(0.5, 4)` receives `0.5003302693760716`; tolerance is unchanged. This spec is not in CI's non-Chromium functional list and previously only gated Chromium.

A raw browser probe, independent of all app decoding/export code, created a mono 44100-Hz AudioBuffer, filled it with 0.5, zeroed frame 64, connected a source directly to OfflineAudioContext.destination and rendered it. It repeated both 4410-frame and 44100-frame source lengths, with target contexts at 22050 and 44100 Hz. For each source length:

```text
source 44100 Hz → context 22050 Hz:
  output[100,512,1024,1500,1800] = 0.5003303289413452 at every point
  interior minimum = maximum = 0.5003303289413452
source 44100 Hz → context 44100 Hz:
  output[100,512,1024,1500,1800] = 0.5 at every point
  interior minimum = maximum = 0.5
```

This isolates a Firefox resampler DC gain of about 1.00066066. Lead disposition: pre-existing browser behavior, outside N5(c); skip the initially proposed base-worktree run, do not replace/calibrate SRC, change no source/assertion/tolerance, add no skip/annotation. The lead will place it on the owner list. It remains visible as one failure in the combined matrix. The native and fallback N5(c) browser tests pass on Firefox, including pitch/duration/rate; native identity is within one LSB.

## Final gates

| Gate | Actual result |
| --- | --- |
| Resume `npx tsc -p tsconfig.app.json --noEmit` | PASS after mechanical class-field fix |
| Final `npm run check` (typecheck, lint, unit, fresh build, PWA verify) | PASS; **1517 / 1517 tests, 139 files**; 89 unique PWA URLs verified |
| `npm run format:check` | PASS |
| Five-profile native/fallback + adapted N5(b) diagnostic run | **19 passed, 1 known Firefox failed, 0 flaky** |
| Raw Firefox SRC diagnosis | **1 passed**; values/method preserved above |
| Required production export-workflow + file-entry-audit + multisample-table-audit, all five profiles | **208 passed, 1 known Firefox failed, 1 pre-existing skipped, 0 flaky**; 210 total, 5.4 minutes |
| Corrected loop-editor + slicing production five-profile specs | **45 passed, 0 failed, 0 flaky**; 1.6 minutes |
| Expanded required five-profile spec set (both invocations combined) | **253 passed, 1 known Firefox failed, 1 pre-existing skipped, 0 flaky**; 255 total |
| First full Chromium (before approved header expectation corrections) | **287 passed, 2 failed, 6 existing skipped, 0 flaky**; 8.9 minutes; both failures resolved by the 45-case run above |
| Final full production Chromium, load 8.91 (below 20) | **289 passed, 6 pre-existing skipped, 0 failed, 0 flaky**; 8.8 minutes |
| `CI=1 npm run test:visual` | **12 passed, 0 failed, 0 flaky**, 38.4 seconds; no baseline changed |
| Output custody | Every run restored and verified **62 / 62 file SHA256 hashes**; final tree matches the original step-0 custody map |
| Cold SPEC/STANDARDS / device acceptance | Lead-owned; not claimed |

Matrix by profile: Chromium 42 passed; Firefox 40 passed / 1 known failed / 1 pre-existing skipped; WebKit, Mobile Chrome and Mobile Safari each 42 passed. The unchanged skipped test is **multisample table 1440px supports keyboard audition while the audio clock advances**: its existing Firefox annotation says the synchronous clock-advance injection is inapplicable because Firefox currentTime is task-stable. Ordinary Enter/Space cases run. The annotation exists at base `9c6c437`; this work adds no skips.

The initial required production matrix command is:

```sh
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/export-workflow.spec.ts tests/e2e/file-entry-audit.spec.ts tests/e2e/multisample-table-audit.spec.ts --workers=1 --retries=0
```

The two subsequently corrected specs were also run in full on all five profiles with `playwright test tests/e2e/loop-editor.spec.ts tests/e2e/slicing.spec.ts --workers=1 --retries=0`. The other three specs are unchanged, and product source is identical across these runs.

Browser commands use production, `--workers=1`, `--retries=0`. Every invocation backs up the whole `output/playwright/`, runs once, restores it, and verifies the complete relative-path/SHA256 map. This resume had seven invocations: native/fallback diagnostic, raw SRC probe, required three-spec matrix, initial full Chromium, corrected two-spec five-profile matrix, final full Chromium, and visual. The prior step-0 invocation also verified the same 62 originals. All 62 original files, including the unrelated untracked folder, remain identical. No output was committed.

The required Max reference call was attempted before audio work; the server withheld its answer because it could not confirm its generated object names. It supplied no usable DSP guidance. No Max object or patch was implemented and no correctness claim relies on the withheld result.

No STATUS.md, GRAPH.md, `.github/`, snapshot, N6/N7, other-model CLI, push, child delegation or vault modification occurred. Test-first red/fix commits remain separate. Independent review and final acceptance remain with the lead.

The six existing standard-Chromium skips cover the dedicated fake-device automatic-sampling case, four guided hardware-flow cases, and the dedicated real-worklet stem-capture device case. Their device configurations are separate from this standard production project. This task changes no skip condition or recording gate.

## Exact approved existing AIFF fixture diff

```diff
diff --git a/src/test/utils/audioFormats.test.ts b/src/test/utils/audioFormats.test.ts
index 783b258..7fb92b4 100644
--- a/src/test/utils/audioFormats.test.ts
+++ b/src/test/utils/audioFormats.test.ts
@@ -63,6 +63,7 @@ vi.mock('../../utils/audio', () => ({
 describe('audioFormats', () => {
   beforeEach(() => {
     vi.clearAllMocks();
+    mockAudioContext.decodeAudioData.mockReset();

     // Setup default mock behavior
     mockAudioContext.decodeAudioData.mockResolvedValue({
@@ -318,7 +319,7 @@ describe('audioFormats', () => {

     it('should read AIF metadata', async () => {
       // Create a mock AIF file with proper structure
-      const aiffBuffer = new ArrayBuffer(300);
+      const aiffBuffer = new ArrayBuffer(88200 + 126);
       const dataView = new DataView(aiffBuffer);

       // Write FORM header
@@ -338,7 +339,7 @@ describe('audioFormats', () => {

       // Write MARK chunk at offset 38
       new Uint8Array(aiffBuffer, 38, 4).set(textEncoder.encode('MARK'));
-      dataView.setUint32(42, 28, false); // MARK chunk size (2 markers, 14 bytes each)
+      dataView.setUint32(42, 36, false); // two padded marker records
       dataView.setUint16(46, 2, false); // numMarkers
       // First marker: loop start
       dataView.setUint16(48, 1, false); // id
@@ -346,28 +347,31 @@ describe('audioFormats', () => {
       dataView.setUint8(54, 10); // name length
       new Uint8Array(aiffBuffer, 55, 10).set(textEncoder.encode('loop start'));
       // Second marker: loop end
-      dataView.setUint16(65, 2, false); // id
-      dataView.setUint32(67, 39690, false); // position (0.9s)
-      dataView.setUint8(71, 8); // name length
-      new Uint8Array(aiffBuffer, 72, 8).set(textEncoder.encode('loop end'));
+      dataView.setUint16(66, 2, false); // id
+      dataView.setUint32(68, 39690, false); // position (0.9s)
+      dataView.setUint8(72, 8); // name length
+      new Uint8Array(aiffBuffer, 73, 8).set(textEncoder.encode('loop end'));
       // Write INST chunk at offset 74 (immediately after MARK chunk: 38 + 8 + 28 = 74)
-      new Uint8Array(aiffBuffer, 74, 4).set(textEncoder.encode('INST'));
-      dataView.setUint32(78, 20, false); // INST chunk size
-      dataView.setUint8(82, 60); // baseNote (middle C)
-      dataView.setInt8(83, 0); // detune
-      dataView.setUint8(84, 0); // lowNote
-      dataView.setUint8(85, 127); // highNote
-      dataView.setUint8(86, 0); // lowVelocity
-      dataView.setUint8(87, 127); // highVelocity
-      dataView.setInt16(88, 0, false); // gain
+      new Uint8Array(aiffBuffer, 82, 4).set(textEncoder.encode('INST'));
+      dataView.setUint32(86, 20, false); // INST chunk size
+      dataView.setUint8(90, 60); // baseNote (middle C)
+      dataView.setInt8(91, 0); // detune
+      dataView.setUint8(92, 0); // lowNote
+      dataView.setUint8(93, 127); // highNote
+      dataView.setUint8(94, 0); // lowVelocity
+      dataView.setUint8(95, 127); // highVelocity
+      dataView.setInt16(96, 0, false); // gain
       // Sustain loop references marker 1 for start, marker 2 for end
-      dataView.setUint16(90, 1, false); // playMode (forward)
-      dataView.setUint16(92, 1, false); // beginLoop (marker id 1 - loop start)
-      dataView.setUint16(94, 2, false); // endLoop (marker id 2 - loop end)
+      dataView.setUint16(98, 1, false); // playMode (forward)
+      dataView.setUint16(100, 1, false); // beginLoop (marker id 1 - loop start)
+      dataView.setUint16(102, 2, false); // endLoop (marker id 2 - loop end)
       // Release loop (not used in this test)
-      dataView.setUint16(96, 0, false); // playMode (no loop)
-      dataView.setUint16(98, 0, false); // beginLoop (unused)
-      dataView.setUint16(100, 0, false); // endLoop (unused)
+      dataView.setUint16(104, 0, false); // playMode (no loop)
+      dataView.setUint16(106, 0, false); // beginLoop (unused)
+      dataView.setUint16(108, 0, false); // endLoop (unused)
+      new Uint8Array(aiffBuffer, 110, 4).set(textEncoder.encode('SSND'));
+      dataView.setUint32(114, 88208, false);
+      dataView.setUint32(4, aiffBuffer.byteLength - 8, false);
       const file = new File([aiffBuffer], 'test.aiff', { type: 'audio/aiff' });
       // Mock the arrayBuffer method
       file.arrayBuffer = vi.fn().mockResolvedValue(aiffBuffer);
@@ -475,7 +479,7 @@ describe('audioFormats', () => {

   describe('AIF metadata parsing edge cases', () => {
     it('should handle AIF files without INST chunk', async () => {
-      const aiffBuffer = new ArrayBuffer(100);
+      const aiffBuffer = new ArrayBuffer(88200 + 54);
       const dataView = new DataView(aiffBuffer);

       // Write FORM header
@@ -496,6 +500,9 @@ describe('audioFormats', () => {
       const { parseFilename } = await import('../../utils/audio');
       vi.mocked(parseFilename).mockReturnValue(['test', 72]);

+      new Uint8Array(aiffBuffer, 38, 4).set(textEncoder.encode('SSND'));
+      dataView.setUint32(42, 88208, false);
+      dataView.setUint32(4, aiffBuffer.byteLength - 8, false);
       const file = new File([aiffBuffer], 'test.aiff', { type: 'audio/aiff' });
       // Mock the arrayBuffer method
       file.arrayBuffer = vi.fn().mockResolvedValue(aiffBuffer);
@@ -508,7 +515,7 @@ describe('audioFormats', () => {
     });

     it('should handle AIF files with MARK chunk', async () => {
-      const aiffBuffer = new ArrayBuffer(200);
+      const aiffBuffer = new ArrayBuffer(88200 + 98);
       const dataView = new DataView(aiffBuffer);

       // Write FORM header
@@ -528,7 +535,7 @@ describe('audioFormats', () => {

       // Write MARK chunk
       new Uint8Array(aiffBuffer, 38, 4).set(textEncoder.encode('MARK'));
-      dataView.setUint32(42, 20, false); // MARK chunk size
+      dataView.setUint32(42, 36, false); // two padded marker records
       dataView.setUint16(46, 2, false); // numMarkers

       // First marker: loop start
@@ -538,11 +545,14 @@ describe('audioFormats', () => {
       new Uint8Array(aiffBuffer, 55, 10).set(textEncoder.encode('loop start'));

       // Second marker: loop end
-      dataView.setUint16(65, 2, false); // id
-      dataView.setUint32(67, 39690, false); // position (0.9s)
-      dataView.setUint8(71, 8); // name length
-      new Uint8Array(aiffBuffer, 72, 8).set(textEncoder.encode('loop end'));
-
+      dataView.setUint16(66, 2, false); // id
+      dataView.setUint32(68, 39690, false); // position (0.9s)
+      dataView.setUint8(72, 8); // name length
+      new Uint8Array(aiffBuffer, 73, 8).set(textEncoder.encode('loop end'));
+
+      new Uint8Array(aiffBuffer, 82, 4).set(textEncoder.encode('SSND'));
+      dataView.setUint32(86, 88208, false);
+      dataView.setUint32(4, aiffBuffer.byteLength - 8, false);
       const file = new File([aiffBuffer], 'test.aiff', { type: 'audio/aiff' });
       // Mock the arrayBuffer method
       file.arrayBuffer = vi.fn().mockResolvedValue(aiffBuffer);
```
