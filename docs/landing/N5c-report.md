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


## Round 2 (N5c-3)

This section supersedes the earlier implementation-only disposition for the new review-fix round. Base: `0d8a22aa892ebbcda2c8540fd7550e7bc075f76d`, branch `harness/studio-landing`. The lead supplied F1–F11, approved the narrowly listed fixture/injection changes after the initial STOP, then added F12 and approved its exact test repair after the timing evidence below. No additional engine or reviewer was dispatched. Final cold review, integration, STATUS/GRAPH/vault updates and device acceptance remain lead-owned. In particular, the final cold reviewer must approve the F12 assertion replacement under GRAPH's test-integrity rule.

### F-item disposition and commit evidence

| Item | Red / evidence commit | Fix / result commit | Result |
| --- | --- | --- | --- |
| F1 — slicer consent, sizes, retained notices | `7642758`; corrected meaningful red `1b70999` (3 failed before the source fix) | `1a27787` (50 passed across slicer consent, existing modal and preflight suites); new-test role typing correction `5e087c7` | Slicer offers consent after native failure, makes no device decode or commit before acceptance, and Cancel imports nothing. Accepted fallback carries `resampled`, both rates and the notice into retained source and every slice. Native size uses header rate; only accepted fallback uses actual device rate. |
| F2 — AIFF/AIFC under 48 kHz | Coverage strengthening, no artificial red (lead accepted) | `fac7ad1` (7 passed) | Injected 48000-Hz context has no `decodeAudioData`; rate is asserted before either AIFF/AIFC import. Existing sample/rate assertions unchanged. |
| F3 — header leniency and safety | `c5781ee` (7 failed) | `0c5aeeb` (14 passed with original native-rate suite); full AIFF metadata entry correction in `9eea23c` | WAV data size 0, 0xFFFFFFFF or past EOF clamps to actual bytes; frame count floors by block alignment. After format and sound are found, trailing malformed chunks are ignored. Positive rates below 8 kHz reach actual buffer/context creation. Channels, preallocation 128 MiB cap and PCM extent checks remain. |
| F4 — non-destructive legacy restore | `be25b39` (2 failed) | `663e5cc` (7 passed including routing suite) | Already-saved source-container parse/native failures fall back to existing legacy decoding. No stored bytes or metadata are rewritten. Mismatches are derived at read time, show both rates, disable Keep original and require explicit export rate. New user imports still require consent. |
| F5 — AIFC endian sample widths | `1cf05b6` (24-bit failed; 16-bit passed) | `120422c` (2 passed) | `sowt` changes only endianness, keeps COMM width; `twos` explicitly uses big-endian PCM at COMM width. Exact signed 16- and 24-bit values pass. |
| F6 — fractional AIFF rates | `7bc08ad` (2 failed) | `975195a` (2 passed); export-planning correction `9eea23c` | Shared `sampleRatesEqual` compares `Math.fround` rates at every native verification, read-time mismatch derivation and export planning. 22254.545454545456-Hz AIFF decodes without consent/notice; its original double rate survives library round-trip. Keep-original multisample export also passes. |
| F7 — narrow native-rate classification | `45936fa` (5 failed) | `a5c6050` (16 passed across classification, fallback and consent suites) | Context/AudioBuffer creation and returned-rate/dimension mismatches are native failures; corrupt/unsupported decode errors and decoder TypeErrors remain ordinary errors, even when fallback is allowed. Browser-encoded WAVs verify rate and use actual decoded dimensions instead of rejecting estimated frame counts. Real context/buffer failures and wrong rates drive plan-level tests. |
| F8 — exact PCM, malformed outcomes, multisample export/preflight | `3523115` (2 failed / 19 passed after new fixture setup was corrected) | `9eea23c` (21 passed) | Exact values cover stereo L/R interleave, unsigned WAV8, WAV24/float32/extensible, signed AIFF8/24/32 and AIFC sowt. Malformed table checks clamped/decoded, ordinary and native-failure outcomes. Multisample fallback target 0 is blocked; explicit 48000 exports 480 frames at 48000 Hz and retains the preflight notice. Additional failures exposed the remaining F3/F6 entry-point checks fixed here. |
| F9 — oversize classification | `382e9ee` (1 failed) | `5d9098d` (parser fix, still 1 failure in AIFF metadata admission), then `b2c0944` (1 passed); compatibility detail `3b87b87` (25 passed with existing format suite) | Cap failures match `/decoded-audio project limit/` and become capacity excess, not rejection or consent. AIFF message retains dimension detail needed by an unchanged existing assertion. |
| F10 — consent test strength | Coverage strengthening, no artificial red (lead accepted) | `8d8a59b`; supported role-option correction `5e087c7` (6 passed) | Original Cancel check now follows promise/timer flushing. Companion tests inspect committed fallback metadata for both instruments, prove no device decode before consent, and exercise multisample FIFO release via the real `requestLoad(null)` path on cancellation. |
| F11 — stale names/comment | Editorial change, no artificial red (lead accepted) | `4e8e076` (25 passed with F9 test) | Only the two approved titles and the INST-offset comment changed; assertions and fixture bytes are untouched. |
| F12 — short Firefox slice audition | External CI red on `0d8a22a`: Quality run 48430497202, Firefox job failed under fail-on-flaky after two failed attempts and retry #2 pass. Local original test: 50/50 on the production bundle built from `120422c` during this round and 50/50 at base `9c6c437`. | `732497c` (repaired Firefox slicing gate: 25 passed, zero retries) | Lead-approved browser-side observer witnesses enabled Stop and clicks that exact element within the same browser task, then asserts a true witness and disabled Stop. Bound remains 5000 ms. No product source change was justified by the measured evidence. Final cold-review approval still required. |

F1's new test harness initially returned unstable player callbacks, which caused its own effect cleanup to abort reading; its acceptance branch also tried Apply without assigning a destination. Both new-fixture setup errors were corrected without changing assertions. The source patch was held aside, production files restored to pre-F1 HEAD, and the corrected tests re-run to a genuine 3-failure red before commit `1b70999`. Reapplying the source patch then passed all 50 affected tests. The later role-query typing correction removes a non-existent Testing Library option from the new cases; string role names remain exact by default. No pre-existing locator or assertion changed there.

The first F9 fix reached the new parser message but the AIFF metadata layer still used an older budget message. The second source fix corrected that layer and passed. A subsequent compatibility wording fix preserved the existing `/dimension|extent|truncated|budget/i` assertion as well as the new project-limit classification. No gate failed twice after a genuine fix attempt.

For F8, the uncommitted new multisample fixture initially omitted its required instrument name; adding a name removed that setup failure. The committed red then contained only the two real low-rate metadata/fractional export defects. In F10's uncommitted companion fixture, the second root was changed from 61 to 59 to respect production's descending root sort while retaining the intended observable row order. No pre-existing assertion or fixture was altered by either new-fixture correction.

### DrumTool no-provider choice

Chose the smaller correct change: keep the no-provider branch non-consenting, but replace a native failure's misleading button promise with `Native-rate import at <rate> Hz is unavailable. No sample was imported.` It does not decode a fallback or import audio. The full provider and slicer paths retain explicit consent. Existing sample-to-slicer metadata also preserves decoded rate and the fallback marker.

### Approved existing test changes: old and new

Every existing numerical/behavioral unit assertion is unchanged. Only the F12 e2e assertions below are replaced, with lead approval and pending cold-review approval. No test was deleted or skipped, no locator broadened, no timeout increased, and no threshold/tolerance changed.

| Location | Old | New |
| --- | --- | --- |
| `nativeSampleRate.test.ts`, AIFF/AIFC case | No explicit context factory or pre-import device-rate assertion | Factory yields `{ sampleRate: 48000, state: 'running', close: vi.fn() }`, deliberately without `decodeAudioData`; assert `(await audioContextManager.getAudioContext()).sampleRate` equals 48000 before import. Existing fixture bytes and sample assertions unchanged. |
| `nativeSampleFallback.test.ts`, context cause | Calls the real adapter with browser encoding; offline factory throws `DOMException('injected native context failure', 'NotSupportedError')` | Unchanged. Exercises real context-creation classification. |
| Same table, decoder cause / generated title | `decoder failure`; throws ordinary `Error('injected decoder failure')`; title expands to `offers fallback explicitly for decoder failure and records both accepted rates` | `AudioBuffer creation failure`; real adapter runs, and an AudioBuffer constructor throws `DOMException('injected native buffer failure', 'NotSupportedError')` only at 44100 Hz. Title expands to `offers fallback explicitly for AudioBuffer creation failure and records both accepted rates`. No injected NativeRateDecodeError class in these classifier tests. |
| Same table, rate cause | Adapter returns 48000 Hz against 44100-Hz header | Unchanged; real classification produces the offer. |
| Same file, retained-offer case | `mockRejectedValue(new Error('injected failure'))` | Adapter returns `{ sampleRate: 48000, channelData: [decoded().getChannelData(0)] }` against a 44100-Hz header. Original no-assets, rejection-message and resample-offer assertions unchanged. |
| Same file, teardown | `vi.restoreAllMocks()` then context cleanup | Also `vi.unstubAllGlobals()` to restore the injected AudioBuffer constructor. |
| `NativeUploadConsent.test.tsx`, UI injection | `mockRejectedValue(new Error('Injected failure'))` | `mockRejectedValue(new NativeRateDecodeError(44100, new Error('Injected failure')))`. UI-layer injection only; classification is covered separately. |
| Same UI test, completion | Assert imported count immediately after consent dialog disappears | Before that exact unchanged assertion, `act` flushes a zero-delay timer and a promise. Committed fallback details are asserted in new companion drum and multisample tests. |
| `aifParser.ts`, `twos` comment | `Signed 16-bit big-endian (standard AIFF)` | `Signed big-endian PCM; sample size comes from COMM.` |
| Same parser, `sowt` comment | `Signed 16-bit little-endian (reverse of 'twos')` | `Signed little-endian PCM; sample size comes from COMM.` |
| `audioFormats.test.ts`, first title | `rejects AIFF when neither browser nor manual decoding yields audio frames` | `rejects AIFF with dimensions but no sound data` |
| Same file, second title | `manually decodes AIFF fallback without allocating a live AudioContext` | `decodes native AIFF PCM without allocating a live AudioContext` |
| Same file, INST comment | `Write INST chunk at offset 74 (immediately after MARK chunk: 38 + 8 + 28 = 74)` | `Write INST chunk at offset 82 (immediately after MARK chunk: 38 + 8 + 36 = 82)` |

Separate ordinary-error cases cover a corrupt browser decode, unsupported AIFC `ima4`, unsupported ADPCM WAV and a decoder TypeError. Each produces an ordinary error and no consent offer. New malformed-header cases cover truncated chunks before sound, SSND offsets beyond the sound extent, odd PCM bytes and chunk padding, zero channels, allocation caps and actual buffer creation failure at a positive 4000-Hz rate.

### F12 cause, timing method and approved old/new

The evidence establishes a latent test race: Stop is enabled only during a short one-shot audition, and a delayed client poll can miss that complete valid state. It does **not** prove that this race caused the particular CI failure. The original no-retry, ten-repeat full slicing spec passed **50/50** on the production bundle built from `120422c` before the test repair and **50/50** at base `9c6c437`. The temporary detached base worktree used the existing node_modules via symlink, built its own production bundle, and was removed after the comparison.

A separate one-case Firefox diagnostic used the same 48000-frame transient WAV (onsets 4000/18000/35000), same UI path, same selected sound and unchanged product bundle. Browser instrumentation recorded the real source `start` and `ended` events plus Stop's disabled-attribute changes. Only the test client's first observation was delayed by 600 ms; audio playback continued normally. Measurements were: click **1251 ms**; source start **1428 ms**, source **48000 Hz**, context **44100 Hz**, **17000 frames / 0.3541666666666667 seconds**; Stop enabled **1429 ms**; source ended and Stop disabled **1787 ms**. Thus playback did start, busy did not prevent the click, the native-rate slice played on the device-rate context, and Stop legitimately returned to disabled before the delayed observation. The diagnostic passed once and was removed; no diagnostic instrumentation entered production or the committed test suite.

The lead approved only this block of `slicing.spec.ts`; the rest of the file is identical to `0d8a22a`.

| Old line/behavior | New line/behavior |
| --- | --- |
| Immediately click `Select sound 2` | First resolve the same exact Stop locator and `await stopButton.evaluateHandle(...)`. Returning an object containing the witness promise acknowledges observer installation **before** the original Select click. |
| `await expect(dialog.getByRole('button', { name: 'Stop', exact: true })).toBeEnabled();` | `const witness = await auditionStopped.evaluate((observation) => observation.witness);` then `expect(witness).toBe(true);` |
| `await dialog.getByRole('button', { name: 'Stop', exact: true }).click();` | Observer calls the real `button.click()` only after seeing `!button.disabled`, then the test asserts `await expect(stopButton).toBeDisabled();` |
| Existing 5000-ms assertion bound | Observer's `setTimeout(() => finish(false), 5000)`; false witness fails if playback never starts. Both success and timeout disconnect the observer and clear its timer. The JS handle is disposed after the witness resolves. |

Exact replacement block:

```ts
  const stopButton = dialog.getByRole('button', { name: 'Stop', exact: true });
  const auditionStopped = await stopButton.evaluateHandle((button) => ({
    witness: new Promise<boolean>((resolve) => {
      const finish = (witness: boolean) => {
        observer.disconnect();
        clearTimeout(timer);
        if (witness) button.click();
        resolve(witness);
      };
      const observer = new MutationObserver(() => {
        if (!button.disabled) finish(true);
      });
      const timer = setTimeout(() => finish(false), 5000);
      observer.observe(button, { attributes: true, attributeFilter: ['disabled'] });
      if (!button.disabled) finish(true);
    }),
  }));
  await dialog.getByRole('button', { name: 'Select sound 2' }).click();
  const witness = await auditionStopped.evaluate((observation) => observation.witness);
  await auditionStopped.dispose();
  expect(witness).toBe(true);
  await expect(stopButton).toBeDisabled();
```

### Round 2 gates

All assigned software gates have completed. The five-profile matrix retains exactly the lead-accepted Firefox failure and pre-existing skip; it is not claimed fully green. Final cold review and the F12 test-integrity approval remain outstanding with the lead. Product source was frozen before the gates; subsequent changes were the approved F12 test block and this report.

<!-- N5C3_GATE_RESULTS -->
| Gate | Actual result |
| --- | --- |
| `npm run check` | PASS: **1564 / 1564 tests in 148 files**; typecheck, lint, fresh production build and PWA verification pass; 89 unique precache URLs verified. |
| `npm run format:check` | PASS, including the repaired F12 block. |
| Required five-profile production matrix, five complete specs, `--workers=1 --retries=0` | **253 passed, 1 known Firefox failed, 1 pre-existing skipped, 0 flaky**, 255 total, 7.0 minutes. Chromium/WebKit/Mobile Chrome/Mobile Safari each 51 passed; Firefox 49 passed, 1 known failed, 1 existing skipped. |
| F12 repaired Firefox slicing `--repeat-each=5 --workers=1 --retries=0` | **25 passed, 0 failed, 0 skipped, 0 flaky**, 1.2 minutes. |
| Full production Chromium | **289 passed, 6 existing skipped, 0 failed, 0 flaky**, 295 total, 8.7 minutes; launch one-minute load **7.056640625** (< 20). Test process exited 0. |
| `CI=1 npm run test:visual` | **12 passed, 0 failed, 0 flaky**, 38.4 seconds; exit 0; no baseline changed. |
| Output custody | Final complete inventory matches **62 / 62** original SHA256 hashes, with no additions or missing files. Seven main-checkout Playwright invocations were restored and verified, including the interrupted matrix and the full-Chromium screenshot recovery described below. The eighth invocation, the base comparison, restored its separate **11 / 11** tracked files. |

The matrix's sole failure is exactly the accepted `decoded non-finite audio stays audible through real browser processing: resample NaN` case, Firefox only: `expect(value(1500)).toBeCloseTo(0.5, 4)` receives **0.5003302693760716**. Its source, assertion, precision and skip policy are unchanged. The sole skip is the existing Firefox `multisample table 1440px supports keyboard audition while the audio clock advances` annotation; ordinary keyboard audition tests run.

Completed matrix command:

```sh
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/file-entry-audit.spec.ts tests/e2e/export-workflow.spec.ts tests/e2e/multisample-table-audit.spec.ts tests/e2e/slicing.spec.ts tests/e2e/loop-editor.spec.ts --workers=1 --retries=0
```
<!-- /N5C3_GATE_RESULTS -->

### Custody and scope

Before every Playwright invocation the whole `output/playwright/` tree was copied privately and its relative-path/SHA256 inventory captured. After each run, outputs were restored and the complete hash map compared. The unrelated `output/playwright/opxy-light-20260930/` directory was never removed or replaced. During the full Chromium run, existing appearance tests rewrote 34 of its PNGs. The first restoration pass deliberately excluded that directory, so the hash check correctly failed rather than silently accepting those changes. Its complete private backup was retained. Before recovery, every affected current hash was checked against the test-produced hash, guarding against intervening edits; only those 34 original files were then restored in place from the backup. A second complete inventory verified all 62 original hashes. The failed custody receipt is retained alongside the successful recovery receipt. No original was deleted, no extra file was introduced, and the untracked folder was never staged. The custody helper now restores test-written originals in that directory individually while preserving the directory itself. One all-profile matrix invocation was interrupted by a tool-turn abort after 127 recorded results (125 passed, the known Firefox failure and the existing Firefox skip), before a final verdict. The runner was no longer alive; its leftover task-owned preview server was terminated. Its private backup was restored and all 62 hashes verified before starting the complete matrix again. This incomplete invocation is not counted as a completed gate or a product failure.

The main candidate has **62 original files** (11 tracked plus the unrelated folder's contents); the base worktree had its own 11 tracked files, separately backed up and verified. Final aggregate verification compares the post-visual complete inventory to the initial pre-reproduction map: all 62 paths and hashes match exactly. Every completed main-checkout receipt (using the corrected recovery receipt for Chromium) has that same original map. The initial failed Chromium custody receipt is preserved rather than overwritten. No output, baseline or snapshot was committed.

No `.github/`, STATUS.md, GRAPH.md, N6+, push, child delegation, other-model CLI or vault edit occurred. The accepted Firefox resample-NaN SRC failure is unchanged: no source, expected value, tolerance or skip was altered. Provider whole-batch cancellation, overlapping consent requests, main-thread PCM/memory and the e2e 48-kHz AudioContext setup remain untouched. Max reference lookup was attempted before DSP work; its generated answer was withheld and supplied no usable guidance. No claim here relies on it.


## Round 3 (N5c-5)

**STOP — G1 persistence contract needs an owner disposition.** Base `994aa4f318cfc77479321681a183e0f73ecbebf5`; branch `harness/studio-landing`. No product code or existing assertion was changed. The lead explicitly authorized this delta-only round and said any remaining blocker goes to the owner. This section records an incomplete round, not acceptance.

### Verified G1 conflict

The new test `src/test/utils/nativeLowRatePersistenceReview.test.ts` constructs the required accepted fallback outcome: original WAV rate 4000 Hz, actual buffer and decoded rate 48000 Hz, `resampled: true`. It exercises real session serialization, real reload and real archive export. Session round-trip passes and preserves both rates. Archive export fails with **`Error: Invalid sample rate`**, at `projectArchive.ts:471` via `validateManifestMetadata`, `validateManifest` and `exportProjectArchive`.

The conflict is specific: `projectSerialization.ts:67–69` persists `sample.originalSampleRate` as `metadata.sampleRate`. Both archive preparation and export copy that metadata unchanged. `projectArchive.ts:471` requires `metadata.sampleRate` to be an integer from 8000 to 768000. Resampling the buffer to 48000 Hz therefore does not make the required 4000-Hz original-rate metadata portable. Lowering that validation is explicitly forbidden by G1. Changing or discarding the original rate would violate the separate-rates requirement. The round must not improvise a persisted metadata representation.

Owner disposition required: authorize how the original sub-8-kHz rate is represented separately from the rate constrained by the existing archive floor. A separate original-rate metadata field could preserve the floor and both rates; that would also need matching serialization, restoration and validation changes. No such extension has been implemented.

### Red/fix ledger and gates

| Item | Red evidence | Fix / status |
| --- | --- | --- |
| G1 — low-rate consent and persistence | `c40da322d24dc407fe6d341c6286886928b5bd25`; `npx vitest run src/test/utils/nativeLowRatePersistenceReview.test.ts`: **1 failed / 1 total**, specifically archive `Invalid sample rate`; session round-trip assertions passed first. The historical temporary log was deleted after transcription. | No fix; STOP for owner disposition. Intake consent tests and decoder floor remain unimplemented. |
| G2 — central fallback cap | Not run | Not started after G1 STOP. |
| G3 — WAV frame stride | Not run | Not started after G1 STOP. |
| G4 — browser AIFC estimated frames | Not run | Not started after G1 STOP. |
| G5 — F12 observer hardening | Not run | Not started after G1 STOP; existing observer block unchanged. |
| G6 — slicer budget tests | Not run | Not started after G1 STOP. |
| `npm run check` / `npm run format:check` | Not run | Assigned gates deferred by STOP; new test alone was formatted with Prettier. |
| Five-profile production matrix | Not run | No Playwright invocation. |
| Firefox slicing, ten repeats | Not run | No Playwright invocation. |
| Full production Chromium | Not run | Load was not sampled; STOP preceded gates. |
| `CI=1 npm run test:visual` | Not run | No baseline or snapshot touched. |

### Approved existing-test delta, not yet applied

The initial STOP identified the existing native-success assertion in `nativeHeaderReview.test.ts:37–43`. The lead's explicit disposition approved replacing only that decode expectation, retaining the header assertion and retitling the test. The rationale was that round 2 F3(d) encoded a decision that G1 now reverses; an equally specific native-limitation rejection is not a weakening. The second STOP occurred before applying this approved change.

| Old | Approved new |
| --- | --- |
| Title: `lets actual buffer creation decide whether a positive sub-8 kHz rate is usable` | Describe the sub-8-kHz native-rate limitation. |
| `expect(header.sampleRate).toBe(4000);` | Exactly unchanged. |
| `const audio = await decodeAudioAtSourceRate(bytes, header); expect(audio.sampleRate).toBe(4000);` | Decode rejects with `NativeRateDecodeError`; assert `sourceRate: 4000`. |

G5 old/new and ordering justification are not available because its authorized implementation has not started. No other existing assertion or fixture changed.

### Custody and scope

No Playwright invocation occurred in this round, so there were no test-written outputs to restore. The complete existing output inventory still contains **62 files**, including the unrelated untracked `opxy-light-20260930/` tree; the SHA256 inventory was transcribed into the custody results before the temporary receipt was deleted. No output was staged or committed. No baseline, snapshot, `.github/`, GRAPH, STATUS, N6+, push, child delegation or other-model CLI was changed or used. Vault and cold-review coordination remain with the lead. The required Max reference lookup was attempted; its generated answer was withheld, so no implementation claim relies on it.


### Continuation after lead disposition — second assertion STOP

The owner delegated the archive disposition to the lead. The lead narrowed G1: keep all audio-payload floors at 8000, add no persisted field, and relax only descriptive `metadata.sampleRate` to finite, greater than zero and at most 768000, permitting fractional values. This supersedes the earlier proposal for a separate persisted field. The native-header test change was also explicitly approved, with its header assertion unchanged.

| Validation | Old | New, explicitly approved |
| --- | --- | --- |
| `projectArchive.ts`, descriptive metadata only | `requireSafeInteger(value.metadata.sampleRate, 8000, 768000, 'sample rate')` | `requireFinite(value.metadata.sampleRate, 'sample rate')`, rejecting `<= 0` and `> 768000`; no integer restriction. |

| Item | Red SHA and outcome | Fix SHA and outcome |
| --- | --- | --- |
| G1 archive rates | `c40da32`, then `2490d87`: 2 failed / 5 passed (low and fractional export failed; all invalid-rate cases passed). One uncommitted new negative-case fixture first lacked a name; adding the required name removed that setup error, without changing assertions. | `ebbb7a8`: 35 passed across the new archive-rate cases and existing archive suite. Both rates and notice survive low-rate archive reload; native fractional AIFF retains its original rate without a notice. Zero, negative, non-finite and above-maximum descriptive rates remain rejected. |
| G1 native limitation and intake | `5e81b04`: 5 failed / 6 passed. | `2f90706`: 38 passed across five suites, including the approved native-header assertion, provider, both upload methods, low-rate slicer cancellation, actual accepted session/archive round trips, and existing slicing utilities. |
| G2 central fallback budget | `a4ac8f3`: 3 failed / 3 total. | `c86bc39`: 3 passed / 3 total. Exact expansion is checked before device decoding, including the 24-byte stored header; estimates bypass pre-check and oversized actual output is rejected after decoding; drop-zone fallback is refused before decoding. |
| G3 WAV stride | `cf3a39f`: 3 failed / 3 total. | `bb8211e`: padded mono PCM24, padded float32 and undersized stride tests pass. Combined with the existing exact suite: 23 passed / 1 failed, exposing the G1 assertion conflict below. |
| G4 browser AIFC frames | `f61965d`: 1 failed / 1 total (native AIFC with 128 decoded frames versus COMM 2 is incorrectly offered consent). | Not implemented: STOP. |
| G5 observer hardening / G6 slicer budgets | Not started | Not implemented: STOP. |

One shared `MINIMUM_SOURCE_SAMPLE_RATE = 8000` now defines the native-payload minimum and replaces identical payload/provenance literals without lowering their values. Slicer source-header parsing admits positive rates to the central consent boundary; its strict source inspection retains the 8000-Hz decode-payload floor, using an explicitly supplied device rate only after consent. No persisted field was added. The existing `metadata` variable and other owner-list items remain untouched.

**STOP: another existing assertion conflicts with G1.** `nativeExactReview.test.ts:211–216`, added in round 2, also requires successful native 4000-Hz AIFF metadata. The required G1 native-rate limitation makes this test fail. The test has not been changed. The broader G3 verification discovered it; this is not a stride failure. No check has failed twice after an attempted fix to its actual cause.

| Existing test | Proposed replacement requiring approval |
| --- | --- |
| Title: `admits usable low-rate AIFF through metadata without a parser-only rejection` | Describe parsing a positive sub-8-kHz AIFF header followed by an explicit native-rate limitation. |
| `const metadata = await readAudioMetadataFromArrayBuffer(bytes, 'low.aiff', bytes.byteLength); expect(metadata.audioBuffer.sampleRate).toBe(4000);` | The same metadata call rejects; inspect the error chain with `nativeRateFailure` and assert `NativeRateDecodeError` with `sourceRate: 4000`. |
| `expect(metadata.sourceSampleRate).toBe(4000);` | Assert the parsed source-header rate is exactly 4000 before the metadata call. The original header remains authoritative even though native import is refused. |

All assigned full gates remain **not run** because the assertion STOP preceded them. No Playwright invocation has occurred. The complete inventory still matches **62 / 62** hashes captured before this round, including every untracked `opxy-light-20260930/` file. No output or forbidden file was committed. The lead/owner must disposition this additional assertion before continuation; no other existing assertion was changed.

### Final resumed disposition and verification

This closeout supersedes the intermediate Round 3 STOP statuses above. Both low-rate assertion changes and the archive descriptive-rate validation change were explicitly approved by the lead, exercising the owner's delegated decision authority. The lead also granted standing approval only for round-2 assertions solely encoding successful native decoding below 8000 Hz. The audit found only the WAV and AIFF assertions listed below; no other existing assertion or fixture was changed.

**G1–G6 implementation is present; the browser matrix has one unexpected unresolved failure for the owner. This is not a fully green N5(c) acceptance claim.** Production source and tests were frozen at `f47bc5e` before the completed gates; the subsequent commit updates this report only. Cold review, integration, STATUS/GRAPH/vault updates and device acceptance remain lead-owned. No review or child agent was dispatched by this worker.

#### G1–G6 red/fix evidence

| Item | Red evidence | Fix and final verification |
| --- | --- | --- |
| G1 — archive descriptive rates | `c40da32`, then `2490d87`: **2 failed, 5 passed**, specifically the 4000-Hz fallback and fractional native AIFF archive exports. | `ebbb7a8`: **35 passed** with the existing archive suite. Descriptive rates are finite, >0 and ≤768000; fractions are allowed. Actual stored-audio and provenance floors remain 8000. The fallback round trip retains 4000/48000, marker and notice; native 22254.545454545456-Hz AIFF retains the original rate without a notice. Zero, negative, non-finite and above-ceiling metadata are rejected. No persisted field was added. |
| G1 — low-rate native limitation and every intake route | `5e81b04`: **5 failed, 6 passed** before the native-floor implementation. | `2f90706`: **38 passed** across five suites. Header parsing still accepts positive rates; a sub-8000 header is a `NativeRateDecodeError` before native allocation. Provider and both upload methods offer consent with no prior decode/commit, Cancel imports nothing, accepted fallback is 48000 Hz with both rates and notice, and real session/archive round trips succeed. Slicer offers the same low-rate consent and Cancel decodes/applies nothing. `9176b40` applies the separately approved AIFF assertion disposition; `5f030f8` removes an unsupported Testing Library role-query typing option from a new case (string-name matching remains exact by default). |
| G2 — central fallback size cap | `a4ac8f3`: **3 failed / 3 total**. | `c86bc39`, with lint-compatible extraction `f47bc5e`: **3 passed / 3 total**. Exact frame expansion is checked before device decoding using `ceil(frames × deviceRate / headerRate) × channels × 4 + 24`; estimates bypass that pre-check. Actual output is checked after decode. Both failures retain the ordinary decoded-audio project-limit message/classification. The drop-zone route refuses an oversized 4000→48000 fallback before device decoding. The shared validator keeps capacity errors independent of the earlier native-rate cause, avoiding an erroneous resample-offer classification. |
| G3 — WAV block alignment | `cf3a39f`: **3 failed / 3 total**. | `bb8211e`: exact PCM24 and float32 padded-frame values pass, and undersized block alignment is rejected with an ordinary error. Following the approved AIFF test update `9176b40`, combined stride/exact suites: **24 passed / 24 total**. Samples use `frame × blockAlign + channel × width`, with packed stride for non-WAV PCM. |
| G4 — all browser frame estimates | `f61965d`: **1 failed / 1 total**; AIFC COMM 2 versus decoded 128 frames wrongly generated a consent offer. | `9e5da26`: **8 passed** across AIFC, classification and fallback-cap suites. Every browser encoding is marked estimated, native acceptance verifies rate plus actual-buffer validity, and the decoded-output cap applies to actual dimensions. Estimated header counts do not trigger the parser's exact-frame allocation cap. AIFC is accepted natively at 44100 Hz, without consent or notice. |
| G5 — F12 observer strength | `e9ce764`: real production Firefox **1 failed / 1 total**, because the old boolean witness could not satisfy the required actionability/order fields. The first implementation run also failed: only `uncovered` was false; `disabledAfterClick` was already true. | `48ff1a6`: native scroll-into-view was added before hit testing, matching the original Playwright click's automatic scrolling. Focused production Firefox **1 passed**; the final five-profile matrix passes this exact slicing case on every profile; complete Firefox slicing repeated ten times: **50 passed, no retries**. |
| G6 — slicer budgets, test-only | No artificial red: this item adds tests of existing budget behavior and requests no production fix. | `1e45f4e`: **46 passed** across the new budget/consent tests and existing modal/consent suites. A temporary 1800-byte test limit admits 441 frames at 44100 Hz (1764 bytes), despite the 48000-Hz estimate being 1920 bytes. After consent, the oversized device-rate path is rejected before the fallback decoder runs; no slice is applied. The limit is restored in `finally`; no production test seam was added. |

Slicer inspection retains its 8000-Hz payload floor. For accepted low-rate fallback only, strict container inspection receives the explicitly chosen device decode rate while retaining the original header rate for source-frame size arithmetic. It validates the same lower and upper payload bounds before fallback decoding. Default inspection still rejects native sub-8000 payload dimensions. `storedAudio` and both archive payload/provenance floor values were replaced only by the shared `MINIMUM_SOURCE_SAMPLE_RATE = 8000`; their values did not change.

#### Approved assertion and validation old/new

| Location / authority | Old | New |
| --- | --- | --- |
| `nativeHeaderReview.test.ts`, explicit first lead approval | Title says actual buffer creation decides usability; header assertion is `expect(header.sampleRate).toBe(4000)`; native decode succeeds and buffer rate is 4000. | Title describes the sub-8-kHz native limitation; **the exact header assertion is unchanged**. The same decode rejects with `NativeRateDecodeError` and `sourceRate: 4000`. |
| `nativeExactReview.test.ts`, explicit subsequent approval and narrowly scoped standing approval | Title claims usable native low-rate AIFF; successful metadata decode has buffer rate 4000 and source rate 4000. | Title describes parsing followed by the native limitation; exact `expect(parseNativeAudioHeader(bytes).sampleRate).toBe(4000)` is retained as the authoritative source-rate check. The same metadata decode rejects; `nativeRateFailure` must find `NativeRateDecodeError` with `sourceRate: 4000`. This case was introduced in round-2 test commit `3523115`; the WAV case was introduced in `c5781ee`. |
| `projectArchive.ts`, explicit narrowed archive disposition | `requireSafeInteger(value.metadata.sampleRate, 8000, 768000, 'sample rate')` | `requireFinite(value.metadata.sampleRate, 'sample rate')`, followed by rejection of `<= 0` or `> 768000`. Only the descriptive original-rate field changes; no new field or payload/provenance validation change. |

#### G5 old/new and ordering justification

| Axis | Round-2 observer | Final Round-3 observer |
| --- | --- | --- |
| Same target and initial visibility | Exact Stop locator; no explicit visibility assertion before selecting. | Same exact locator, plus `await expect(stopButton).toBeVisible()` before selecting. Observer installation is acknowledged before the same Select sound 2 click. |
| Actionability at enabled Stop | Sees `!button.disabled`, calls `button.click()`, returns boolean true. | After enabled Stop is observed, performs the automatic scroll the original Playwright click supplied, then records `button.isConnected`, `button.checkVisibility()`, absence of `aria-disabled="true"`, and a centre-point `document.elementFromPoint` hit on the button or a descendant, all **before** the real `button.click()`. Each field is asserted true. |
| Click caused Stop state | Final disabled assertion alone also passes after natural clip completion. | Immediately after real `button.click()`, schedules **one zero-delay task**, then records and asserts `button.disabled === true`. The final `toBeDisabled()` assertion is also retained. No elapsed-millisecond threshold is used. |
| Never-start case and bound | Resolves false after 5000 ms. | Still resolves false after 5000 ms; a false witness fails the required object assertions. No timeout increase. |
| Cleanup | Disconnect observer/clear timer on finish; dispose handle after normal resolution. | Finish disconnects observer and clears both timers. `try/finally` also explicitly cancels the observation and disposes the handle if selection, evaluation or an assertion fails. |

Firefox did flush the stop state by the next zero-delay task, including the initial hit-test failure and all final successful repetitions. No alternative ordering scheme was needed. The first hardened run's hit-test failure was transcribed above before its temporary log was deleted; adding instantaneous scroll-into-view was an actionability repair rather than an assertion relaxation. The exact baseline and final file prefixes/suffixes were compared: **every byte outside the approved observer block matches `994aa4f`**. No other line in `slicing.spec.ts` changed.

#### Final gate totals

| Gate | Actual result |
| --- | --- |
| `npm run check` | **PASS: 1584 / 1584 tests, 155 / 155 files**; typecheck, lint, production build and PWA verification pass (89 unique precache URLs). The initial attempt stopped at two new catch-local capacity throws rejected by `preserve-caught-error`; `f47bc5e` extracted the validator, targeted lint/tests passed, then the complete gate passed. |
| `npm run format:check` | **PASS**. |
| Required five-profile production matrix, `--workers=1 --retries=0` | **252 passed, 2 failed, 1 existing skipped, 0 flaky**, 255 total, 7.6 minutes. Chromium 51 passed; Firefox 49 passed / 1 accepted failed / 1 existing skipped; WebKit 51 passed; Mobile Chrome 51 passed; Mobile Safari 50 passed / 1 unexpected failed. This gate is **not accepted**. |
| Complete Firefox `slicing.spec.ts --repeat-each=10 --workers=1 --retries=0` | **50 passed, 0 failed, 0 skipped, 0 flaky**, 2.6 minutes. |
| Full production Chromium, `--project=chromium --workers=1 --retries=0` | **289 passed, 6 existing skipped, 0 failed, 0 flaky**, 295 total, 8.3 minutes; exit 0. Launch one-minute load **8.26123046875** (<20); load receipt retained. |
| `CI=1 npm run test:visual` | **12 passed, 0 failed, 0 flaky**, 38.6 seconds; exit 0. All **13 tracked baseline/snapshot paths** retain their hashes; no baseline changed. |
| Custody | **62 / 62 original SHA256 hashes match**, with no missing or added paths, after each of **7 Playwright invocations** and in the final aggregate comparison. |

The accepted Firefox failure is unchanged: `decoded non-finite audio stays audible through real browser processing: resample NaN`, `expect(value(1500)).toBeCloseTo(0.5, 4)` receives **0.5003302693760716**. The existing skip is Firefox's 1440px keyboard-audition-while-clock-advances case. No tolerance, source, expected value or skip policy was changed.

**Unexpected matrix failure for the owner:** Mobile Safari `decoded non-finite audio stays audible through real browser processing: normalise Infinity`, `export-workflow.spec.ts:534`, timed out at 30000 ms selecting `#bit-depth`. The control resolved but remained not visible. The saved failure snapshot shows `hazard.wav` loaded in the focused editor; `openAdvanced` had returned after its disclosure click. The source rate in this test is 44100 Hz, so the new low-rate consent branch is not involved. Root cause and baseline attribution are **not established**; it is not labeled a known failure or flake. The worker made no disclosure/helper/assertion change and did not rerun this case or the matrix to obtain a greener result. The full failure, exact counts and saved error-context facts were transcribed above before their temporary files were deleted. Repair or test changes for this disclosure failure require a separate owner/lead scope disposition. The remaining independent gates were run on the frozen candidate.

#### Final custody and scope

Before every Playwright invocation, the entire output tree was privately backed up and its relative-path/SHA256 inventory captured. After every outcome (the intentional red, the initial actionability failure, successful focused test, failed matrix, ten-repeat Firefox gate, full Chromium and visual gate), original output files were restored and all 62 hashes verified. The untracked `opxy-light-20260930/` directory was preserved in place; appearance-test writes to original PNGs were restored individually. The final whole-tree map is identical to the initial pre-round map, with no extra files. All seven receipts have that same original map before and after. The aggregate custody proof, baseline hash maps, launch-load receipt and copies of the command logs are retained privately in `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n5c5-evidence-awg1rfx8`. No backup restoration failed in this round. The accepted Firefox failure and unexpected Mobile Safari failure are preserved rather than replaced with subsequent greener matrix results.

No baseline/snapshot, `.github/`, STATUS, GRAPH, N6+, push, child delegation or other-model CLI was changed or used. No test was deleted or skipped, no timeout or numerical tolerance was loosened, and all pre-existing assertions other than the two explicitly approved sub-8-kHz cases and G5's approved observer block remain unchanged. The native-rate error's bare stored-audio catch, DrumTool items, slicer focus return and implicit metadata type, sampleRateStatus import, OP-1 bypass, missing twos24/DrumTool-message cases, known Firefox SRC failure and earlier owner-list items were left untouched. The output tree was never staged.


## Round 3 Mobile Safari classification

The lead authorized diagnosis only, without product or test changes, and prescribed two ten-repeat production runs of the unchanged `normalise Infinity` export case on Mobile Safari. This is classification evidence, not a rerun to replace the failed five-profile matrix.

| Revision | Outcome | Duration |
| --- | --- | --- |
| Round-3 tested HEAD `49b805074f114ebc60c743fb627b1e0bdc3befae` | **10 passed, 0 failed, 0 skipped, 0 flaky; retries 0; exit 0** | 22.2 seconds |
| Round-2 base `994aa4f318cfc77479321681a183e0f73ecbebf5` | **10 passed, 0 failed, 0 skipped, 0 flaky; retries 0; exit 0** | 23.6 seconds |

Both runs used exactly:

```sh
PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/export-workflow.spec.ts -g "normalise Infinity" --project="Mobile Safari" --workers=1 --retries=0 --repeat-each=10
```

The HEAD run used the final Round-3 production build: source and tests were unchanged between the build and the tested HEAD (only the report had changed). The base run used a newly created detached git worktree outside the repository, with node_modules symlinked to the existing dependency installation and its own fresh `npm run build`. That build passed typechecking, production bundling and PWA verification, including 89 unique precache URLs. Its preview server served that worktree's own production output. No source, test, configuration or baseline change was made at either revision.

**Classification: lead rule (b), passes at both revisions.** Under the lead's prescribed decision rule, the original Mobile Safari failure is classified as a pre-existing intermittent failure for the owner list; the lead owns that owner-list update. The lead reports this spec is CI-gated on Chromium, and no CI configuration was changed. The twenty standalone diagnostic passes do not establish the race mechanism or independently prove baseline causality. Neither diagnostic run failed, so no new failure trace/snapshot was generated and the conditional failure-capture step did not apply. The original matrix evidence remains a 30000-ms timeout with the resolved bit-depth control hidden after the helper returned; it does not establish whether the disclosure was double-toggled or never received the click. No such click-history claim is made here.

The original matrix result remains **252 passed, 2 failed, 1 existing skipped**; it has not been replaced or represented as a freshly green matrix. No full matrix rerun or fix was attempted in this diagnosis-only step.

**Custody:** before each diagnostic invocation, the entire output/playwright tree was backed up. The base comparison received an exact temporary copy of the same 62-file inventory, including the unrelated untracked appearance folder. After both invocations, each complete before/after map matched **62 / 62 original SHA256 hashes** with no extra or missing paths. The landing worktree's final map also matched the original map after the base run. The temporary base worktree was then removed. All worker-created Round-3 temporary logs, custody receipts, manifests and evidence folders were deleted after the required counts, failure facts and custody results were transcribed into this report. Earlier temporary-file references in the Round-3 history are no longer live evidence locations; this section and the preceding report tables retain the results in prose. No output or evidence file was committed, and no push occurred.


## Round 4 (N5c-10)

The lead authorized a final delta-only round on base `c776f71f9747a44d56a29f3d5ccc7f26a089cc46`, limited to H1–H4. The production/test candidate is `f409152`; subsequent changes in this round are report-only. Cold review, integration, STATUS/GRAPH/vault changes and device acceptance remain lead-owned. This worker dispatched no child or reviewer.

### H1–H4 changes and evidence

| Item | Commit(s) | Result |
| --- | --- | --- |
| H1 — restore original-rate AIFF metadata coverage | `f409152` | Added an explicit allowResampled metadata leg with an injected 48000-Hz factory and `C3` mapping. It asserts `sourceSampleRate === 4000`, buffer rate 48000 and `resampled === true`. The existing exact header assertion and native-rejection leg are unchanged. |
| H2 — accepted sub-8-kHz slicer path | `f409152` | Added a modal case importing 4000-Hz WAV via Import resampled, reaching Sound 1 of 1, observing analysis at 48000 Hz and the persistent notice, then applying a slice with original rate 4000, decoded rate 48000, the resampled marker and provenance sourceSampleRate 48000. Added strict inspection cases: no decoded rate rejects; 48000 passes while preserving header rate 4000; 7999 rejects. These test existing behavior and required no production fix. |
| H3 — bounded decode-only context | Red `c899560`; fix `80d8ae8` | The independent AIFC ima4 and ulaw fixtures declare 0xFFFFFFFF frames. Both red cases failed because the context constructor received 4294967295 rather than a bounded length: **2 failed, 1 passed / 3 total**. The fix changes only the decode-only context length to 1, retaining its rate and all rate/output-cap checks. The same suite then passed **3 / 3**; neither huge-estimate case produces NativeRateDecodeError, the consent-offer classification. Each returns the actual 128-frame native 44100-Hz buffer. |
| H4 — prove Stop was initially disabled | `f409152` | Added exactly one line immediately before evaluateHandle installs the observer. No other byte in slicing.spec.ts changed from the round-3 base. |

**H1 meaningfulness check:** temporarily removing only the AIFF `sampleRate = header.sampleRate` override in audioFormats.ts made the new fallback test fail: expected original rate **4000**, received parser-clamped **44100**. The focused mutation run had **1 failed, 21 filtered-out tests**. The override was restored in a finally block and is not part of the committed delta. The restored combined H1–H3 suites passed **52 / 52 tests across 4 files**. No existing assertion was deleted, skipped, replaced or weakened; H4 adds its single approved assertion.

**H3 boundary detail:** an initial uncommitted test attempted the huge AIFC count through ordinary metadata import; the metadata parser's separate existing capacity check rejected it before reaching the offline constructor. The committed regression therefore exercises the real parseNativeAudioHeader → decodeAudioAtSourceRate boundary, whose estimated count bypasses the exact-frame cap. A constructor double refuses lengths above 128, independently exposing the allocation error without attempting a real huge allocation. The final cases assert no native-rate failure (the resample-offer predicate), no other failure, and the actual native output dimensions. The metadata parser's separate check was left unchanged.

| H4 old | H4 new |
| --- | --- |
| Visible Stop assertion → evaluateHandle installs observer → Select sound 2 starts playback. | Same visible assertion → **await expect(stopButton).toBeDisabled()** → same observer installation → same Select sound 2 click. All downstream actionability, click-order, cleanup and final disabled assertions remain unchanged. |

### Round-4 gate totals

| Gate | Actual result |
| --- | --- |
| `npm run check` | **PASS: 1591 / 1591 tests, 155 / 155 files**; typecheck, lint, production build and PWA verification pass (89 unique precache URLs). |
| `npm run format:check` | **PASS**; all matched source/test files use Prettier style. |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/slicing.spec.ts tests/e2e/file-entry-audit.spec.ts --workers=1 --retries=0` | **120 passed, 0 failed, 0 skipped, 0 flaky**, 120 total, 3.1 minutes; exit 0. Chromium, Firefox, WebKit, Mobile Chrome and Mobile Safari each pass 24 / 24. |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test tests/e2e/slicing.spec.ts --project=firefox --repeat-each=10 --workers=1 --retries=0` | **50 passed, 0 failed, 0 skipped, 0 flaky**, 50 total, 2.8 minutes; exit 0. |
| `PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium --workers=1 --retries=0` | **289 passed, 6 existing skipped, 0 failed, 0 flaky**, 295 total, 8.4 minutes; exit 0. Launch one-minute load **7.93115234375** (<20), so the full gate ran. |
| `CI=1 npm run test:visual` | **12 passed, 0 failed, 0 skipped, 0 flaky**, 39.4 seconds; exit 0. All 13 tracked baseline/snapshot hashes are unchanged; no baseline was created or updated. |

### Round-4 custody and scope

Before each of the **4 Playwright invocations** (five-profile matrix, ten-repeat Firefox, full Chromium and CI visual), the entire output/playwright tree was backed up with its relative-path/SHA256 map. After every outcome it was restored and verified **62 / 62**, with no missing, changed or added paths. The untracked opxy-light-20260930 tree was included and verified file by file. The final aggregate map also matches 62 / 62; the original inventory JSON has SHA256 `f5b0fc4c72e95fa742562a12eab12274e819d07c5720635557cc409ef01f1301`. All 19 protected-file hashes, including the 13 baseline/snapshot paths, GRAPH, STATUS and the tracked .github files, remain unchanged.

The 79 obsolete n5c-prefixed temporary files and the leftover n5c3 temporary folder were deleted. Four historical report citations to deleted temporary files were replaced with their already-transcribed results; no temporary path is cited for this round. Round-4 temporary logs, backups and custody receipts were deleted after transcription and final verification. No output file was staged or committed.

All assigned round-4 gates pass on the frozen source/test candidate. The scoped delta consists only of H1–H4 and this report. No existing assertion was replaced or removed, and the only change to an existing e2e test is the H4 addition documented above. No timeout, tolerance, skip, baseline, snapshot, .github, STATUS, GRAPH, N6+, push, child delegation or other-model CLI was changed or used. All owner-list exclusions remain untouched, including the known Firefox resample-NaN and intermittent Mobile Safari normalise-Infinity failures; the narrower required matrix does not execute those export-workflow cases and does not replace the historical round-3 failure record. Cold review and final N5(c) acceptance remain with the lead.
