# N5(b)/(d) implementation report

Scope: only N5(b) and (d), built in the assigned `op-patchstudio-landing` worktree on `harness/studio-landing`, starting at `88fb5e7`. No push, merge, snapshot, GRAPH, STATUS, or CI workflow changes. Lead owns integration and cold SPEC/STANDARDS review; this is an implementation handoff, not node acceptance.

## Commits (red before green)

| Item | Red | Green | Evidence |
|---|---|---|---|
| (b), core | `e68cafb` | `06f2446` | 32-bit request rejects before fix; positive WAV boundaries, exact-double quantiser, float header recognition, real drum/multisample ZIP exports and repeated preflight coverage |
| (d) | `6b7da25` | `fb927e7` | Rule fails on four stray console calls, then lint passes |
| (b), library warning path | `c5a259a` | `9ac5646` | Batch export discarded warnings; test asserts delivery before every returned archive; UI test checks persistent warnings before/after two downloads |
| (b), negative half-LSB neighbour | `d3adc28` | `c975d2d` | Direct double below the negative half threshold incorrectly rounded to -1; fractional comparison returns 0 |

No pre-commit hook prevented red commits; no hook was bypassed.

## Implementation and acceptance mapping

- WAV IEEE float (format tag 3) is reported as `IEEE Float`, `isFloat: true`, depth 32. The public metadata adapter preserves `isFloat`; existing PCM test adapters remain compatible with the optional metadata field.
- Both drum and multisample use the central conversion plan. A float source with Original depth selects 24-bit PCM, for WAV and AIFF output; AIFF no longer implicitly inherits floating-point output from Original. Explicit AIFF float32 requests remain float.
- `quantisePcm24` is pure and exported from `src/utils/pcmQuantisation.ts`; it accepts `ArrayLike<number>` without an intermediate Float32Array. It returns converted `Int32Array` values and `sanitisedSamples`/`clippedSamples` counts.
- Conversion order: replace each non-finite value with 0 and count sanitised; clamp finite values to [-1,1] and count clipped; multiply negatives by 8,388,608 and non-negatives by 8,388,607; round nearest with halves away from zero; saturate to [-8,388,608,8,388,607]. The rounding compares the fractional part directly so adding 0.5 cannot create a false tie. WAV and AIFF PCM24 writers share it.
- Legacy `audioBufferToWav(buffer, 32)` requests produce PCM24 instead of throwing. Other unsupported depths still reject.
- Existing device preflight's persistent Review list displays a warning for each included float source converted to PCM on each opening/export, including explicit lower PCM depths. It reports source counts plainly: `float: float audio will be converted to 24-bit PCM. Source samples before export processing: 3 sanitised, 2 clipped.` Counts deliberately describe source values before resampling, channel conversion, normalization or loop cutting, rather than claiming to measure processed output.
- The final export-path audit also covered library batch/collection exports. Their preflight warnings now flow through a callback to a persistent library export preflight list, which remains after download. It resets and repopulates on each export. This closes the path that previously calculated and discarded warnings.
- Exact-double unit cases cover every GRAPH value: +1 -> 8,388,607; -1 -> -8,388,608; 1.5 -> 8,388,607 with 1 clipped; +/-Inf -> 0 with 1 sanitised each and 0 clipped; NaN -> 0 with 1 sanitised; +0.5/8,388,607 -> 1; -0.5/8,388,608 -> -1. Added -1.5 and the double immediately below the negative half threshold. Combined test confirms 3 sanitised and 2 clipped, without double-counting infinities.
- File tests build stereo float32 WAV bytes, decode those actual stored float32 values at the decoder boundary, and inspect the PCM24 integers inside both drum and multisample ZIP exports. Expected integers come from the decoded float32 values. Positive midpoint neighbours are `2**-24` and `2**-24 + 2**-46`, both float32-representable and on opposite sides of the true positive midpoint; expected output is 0/1. The first attempted upper neighbour (`+2**-47`) was still below the midpoint and was corrected without weakening the 0/1 assertions.
- Real-browser export test uploads float32 WAV with +/-1, 1.5, and both positive midpoint neighbours; inspects actual downloaded PCM24 bytes; and checks persistent warning visibility before and after two downloads. Unit fixtures additionally cover NaN and infinities, which real browser decoders may sanitise themselves.

## (d) logging scope

`no-console: ['error', { allow: ['warn', 'error'] }]` applies to `src/**/*.{ts,tsx,js}`. Removed the AIF format-detection debug print, three library test debug/success prints, and commented MIDI/virtual-keyboard debug logging. No normal status log was relabelled as a warning/error.

Two narrow exceptions, rather than a test-wide disable:

- `src/test/components/PWAInstallPrompt.test.tsx` also permits `log`, because its existing assertions inspect `console.log` to prove the prompt does not log.
- `src/test/utils/libraryStorageHardening.test.ts` also permits `info` for its existing storage benchmark measurements.

Node scripts under `scripts/` are outside the app-source rule: their console output is intentional CLI progress, generated-file inventories, verification receipts and operator instructions. They are unchanged; no global or script-wide rule disable was introduced. The README example remains documentation, not app code.

## Sanctioned assertion replacement

Only the existing unsupported-depth assertion is replaced. All other pre-existing behavioural assertions remain; the library test edits remove print statements only. New tests add coverage.

Old (`src/test/utils/audio.test.ts`, baseline line 730):

```ts
    it('should throw error for unsupported bit depth', async () => {
      const mockBuffer = createMockAudioBuffer(1000, 44100);

      await expect(audioBufferToWav(mockBuffer, 32)).rejects.toThrow('Unsupported bit depth: 32');
    });
```

New:

```ts
    it('converts a 32-bit float request to 24-bit PCM with boundary handling', async () => {
      const values = Float32Array.from([1, -1, 1.5, -1.5, NaN]);
      const mockBuffer = {
        ...createMockAudioBuffer(values.length, 44100),
        getChannelData: () => values,
      };
      const bytes = new DataView(await (await audioBufferToWav(mockBuffer, 32)).arrayBuffer());
      expect(bytes.getUint16(20, true)).toBe(1);
      expect(bytes.getUint16(34, true)).toBe(24);
      const integers = Array.from(values, (_, index) => {
        const offset = 44 + index * 3;
        return (
          bytes.getUint8(offset) |
          (bytes.getUint8(offset + 1) << 8) |
          (bytes.getInt8(offset + 2) << 16)
        );
      });
      expect(integers).toEqual([8388607, -8388608, 8388607, -8388608, 0]);
    });
```

## Red evidence

### (b) core failing run, before implementation

Command: `npm test -- src/test/utils/audio.test.ts src/test/utils/floatPcmExport.test.ts` (exit 1).

The newly requested pure conversion module was absent, so its suite could not load; independently, the positive replacement test ran and failed on the unsupported-depth throw. This is not reported as 13 individually executed red quantiser cases.

```text
> op-patchstudio@0.16.0 test
> vitest --run src/test/utils/audio.test.ts src/test/utils/floatPcmExport.test.ts


 RUN  v4.1.6 /Users/stevencommander/Developer/AI/OP Patch Studio/op-patchstudio-landing

 ❯ src/test/utils/floatPcmExport.test.ts (0 test)
 ❯ src/test/utils/audio.test.ts (69 tests | 1 failed) 17ms
       × converts a 32-bit float request to 24-bit PCM with boundary handling 3ms

⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/test/utils/floatPcmExport.test.ts [ src/test/utils/floatPcmExport.test.ts ]
Error: Failed to resolve import "../../utils/pcmQuantisation" from "src/test/utils/floatPcmExport.test.ts". Does the file exist?
  Plugin: vite:import-analysis
  File: /Users/stevencommander/Developer/AI/OP Patch Studio/op-patchstudio-landing/src/test/utils/floatPcmExport.test.ts:3:30
  1  |  import { afterEach, describe, expect, it, vi } from "vitest";
  2  |  import JSZip from "jszip";
  3  |  import { quantisePcm24 } from "../../utils/pcmQuantisation";
     |                                 ^
  4  |  import { audioContextManager } from "../../utils/audioContext";
  5  |  import { readAudioMetadataFromArrayBuffer } from "../../utils/audioFormats";
 ❯ TransformPluginContext._formatLog ../../OP%20Patch%20Studio/op-patchstudio-landing/node_modules/vite/dist/node/chunks/config.js:29079:43
 ❯ TransformPluginContext.error ../../OP%20Patch%20Studio/op-patchstudio-landing/node_modules/vite/dist/node/chunks/config.js:29076:14
 ❯ normalizeUrl ../../OP%20Patch%20Studio/op-patchstudio-landing/node_modules/vite/dist/node/chunks/config.js:27199:18
 ❯ ../../OP%20Patch%20Studio/op-patchstudio-landing/node_modules/vite/dist/node/chunks/config.js:27257:32
 ❯ TransformPluginContext.transform ../../OP%20Patch%20Studio/op-patchstudio-landing/node_modules/vite/dist/node/chunks/config.js:27225:4
 ❯ EnvironmentPluginContainer.transform ../../OP%20Patch%20Studio/op-patchstudio-landing/node_modules/vite/dist/node/chunks/config.js:28877:14
 ❯ loadAndTransform ../../OP%20Patch%20Studio/op-patchstudio-landing/node_modules/vite/dist/node/chunks/config.js:22746:26

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯


⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/test/utils/audio.test.ts > audio utilities > audioBufferToWav > converts a 32-bit float request to 24-bit PCM with boundary handling
Error: Unsupported bit depth: 32. Supported: 8, 12, 16, 24
 ❯ Module.audioBufferToWav src/utils/wavExport.ts:31:11
     29|   // Validate bit depth
     30|   if (![8, 12, 16, 24].includes(bitDepth)) {
     31|     throw new Error(`Unsupported bit depth: ${bitDepth}. Supported: 8,…
       |           ^
     32|   }
     33|
 ❯ src/test/utils/audio.test.ts:733:47

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/2]⎯


 Test Files  2 failed (2)
      Tests  1 failed | 68 passed (69)
   Start at  01:04:55
   Duration  436ms (transform 104ms, setup 121ms, import 78ms, tests 17ms, environment 395ms)
```

### (d) failing lint run with rule enabled, before removals

Command: `npm run lint` (exit 1).

```text
> op-patchstudio@0.16.0 lint
> eslint .


src/test/utils/libraryUtils.test.ts
  593:5  error  Unexpected console statement. Only these console methods are allowed: warn, error  no-console
  843:5  error  Unexpected console statement. Only these console methods are allowed: warn, error  no-console
  880:5  error  Unexpected console statement. Only these console methods are allowed: warn, error  no-console

src/utils/audioFormats.ts
  125:11  error  Unexpected console statement. Only these console methods are allowed: warn, error  no-console

✖ 4 problems (4 errors, 0 warnings)
```

### (b) batch path failing run

Command: `npm test -- src/test/utils/libraryBatchExport.test.ts` (exit 1).

An initial fixture attempt used NaN in stored audio and was rejected by the existing storage validator before reaching the callback assertion. The fixture was corrected to finite stored audio (0 sanitised, 1 clipped); that storage rule was preserved. The committed red test below then fails for the intended absent warning callback.

```text
> op-patchstudio@0.16.0 test
> vitest --run src/test/utils/libraryBatchExport.test.ts


 RUN  v4.1.6 /Users/stevencommander/Developer/AI/OP Patch Studio/op-patchstudio-landing

 ❯ src/test/utils/libraryBatchExport.test.ts (6 tests | 1 failed) 18ms
     × reports float conversion preflight warnings before returning every batch archive 4ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/test/utils/libraryBatchExport.test.ts > library batch export > reports float conversion preflight warnings before returning every batch archive
AssertionError: expected "vi.fn()" to be called with arguments: [ 'Float kit', …(1) ]

Number of calls: 0

 ❯ src/test/utils/libraryBatchExport.test.ts:175:26
    173|       const onWarnings = vi.fn();
    174|       const archive = await buildLibraryBatchArchive([saved], { onWarn…
    175|       expect(onWarnings).toHaveBeenCalledWith('Float kit', [
       |                          ^
    176|         'float.wav: float audio will be converted to 24-bit PCM. Sourc…
    177|       ]);

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 5 passed (6)
   Start at  01:18:08
   Duration  731ms (transform 214ms, setup 89ms, import 254ms, tests 18ms, environment 285ms)
```

### (b) negative half-LSB neighbour failing run

Command: `npm test -- src/test/utils/floatPcmExport.test.ts` (exit 1).

```text
> op-patchstudio@0.16.0 test
> vitest --run src/test/utils/floatPcmExport.test.ts


 RUN  v4.1.6 /Users/stevencommander/Developer/AI/OP Patch Studio/op-patchstudio-landing

 ❯ src/test/utils/floatPcmExport.test.ts (14 tests | 1 failed) 16ms
     × quantises -5.960464477539062e-8 exactly 4ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/test/utils/floatPcmExport.test.ts > float PCM conversion contract > quantises -5.960464477539062e-8 exactly
AssertionError: expected [ -1 ] to deeply equal [ +0 ]

- Expected
+ Received

  [
-   0,
+   -1,
  ]

 ❯ src/test/utils/floatPcmExport.test.ts:94:39
     92|   ])('quantises %s exactly', (value, expected, sanitisedSamples, clipp…
     93|     const result = quantisePcm24([value]);
     94|     expect(Array.from(result.values)).toEqual([expected]);
       |                                       ^
     95|     expect(result.sanitisedSamples).toBe(sanitisedSamples);
     96|     expect(result.clippedSamples).toBe(clippedSamples);

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed (1)
      Tests  1 failed | 13 passed (14)
   Start at  01:20:57
   Duration  577ms (transform 195ms, setup 56ms, import 224ms, tests 16ms, environment 196ms)
```

## Green evidence and gates

Final source commit: `c975d2de1b2bd6677f7538b032b4f82178d7b8f5` (report-only commit follows). Source/config/test manifest SHA256 (sorted `path<TAB>sha256` lines, excluding this report): `b74fd3ff7937e04b4483aaa65f7a163fd8af35d32a9786a835902015f8291d12`.

| Gate | Passed | Skipped | Failed | Flaky | Exit |
|---|---:|---:|---:|---:|---:|
| `npm run check`: unit suite (124 files), typecheck, lint, build + PWA | 1,299 unit tests | 0 | 0 | — | 0 |
| `npm run format:check` | all matched files | 0 | 0 | — | 0 |
| Full production Chromium | 280 | 6 | 0 | 0 | 0 |
| Firefox: Quality functional list + export workflow | 102 | 1 | 0 | 0 | 0 |
| WebKit: same | 103 | 0 | 0 | 0 | 0 |
| Mobile Chrome: same | 96 | 7 | 0 | 0 | 0 |
| Mobile Safari: same | 96 | 7 | 0 | 0 | 0 |
| Visual (`CI=1`, updates disabled) | 12 | 0 | 0 | 0 | 0 |

Focused green evidence: core audio/float/format/preflight suite 113 passed before supplemental cases; library UI + batch suites 40 passed; final exact-double/float export suite 14 passed; `npm run lint` after (d) exited 0 with no diagnostics. The final full 1,299-test run covers all supplemental tests on the final source.


Browser command details are below. All browser runs use the fresh production build except the visual configuration, whose existing command starts Vite as specified by the repository. No source edits or builds overlap the final browser sequence. Retries are 0 and CI's fail-on-flaky stays enabled; no failed test was retried into a passing total.

```sh
CI=1 PLAYWRIGHT_PRODUCTION=1 npx playwright test --project=chromium --workers=2 --retries=0 --global-timeout=900000
CI=1 PLAYWRIGHT_PRODUCTION=1 npx playwright test --config=playwright.visual.config.ts
```

Each functional profile (`firefox`, `webkit`, `Mobile Chrome`, `Mobile Safari`) ran these 22 Quality specs plus `tests/e2e/export-workflow.spec.ts`, with `CI=1 PLAYWRIGHT_PRODUCTION=1`, `--workers=2 --retries=0 --global-timeout=900000` and its exact `--project` name:

```text
tests/e2e/audio-settings-audit.spec.ts
tests/e2e/settings-control-audit.spec.ts
tests/e2e/slicing.spec.ts
tests/e2e/keyboard-platform.spec.ts
tests/e2e/studio-design-contract.spec.ts
tests/e2e/table-control-audit.spec.ts
tests/e2e/multisample-table-audit.spec.ts
tests/e2e/focus-control-audit.spec.ts
tests/e2e/library-control-audit.spec.ts
tests/e2e/instrument-utility-audit.spec.ts
tests/e2e/shell-utility-audit.spec.ts
tests/e2e/library-order-audit.spec.ts
tests/e2e/drum-row-actions-audit.spec.ts
tests/e2e/focus-entry-audit.spec.ts
tests/e2e/envelope-control-audit.spec.ts
tests/e2e/marker-actions-audit.spec.ts
tests/e2e/guide-control-audit.spec.ts
tests/e2e/demo-control-audit.spec.ts
tests/e2e/file-entry-audit.spec.ts
tests/e2e/directory-upload-helper.spec.ts
tests/e2e/modal-cancellation-audit.spec.ts
tests/e2e/mobile-row-drop-audit.spec.ts
```

The earlier core-only Chromium gate passed 280 tests, skipped 6, failed 0, flaky 0. The next attempted gate was deliberately interrupted (exit 130; 47 passed, 1 skipped) to correct the discovered double-rounding edge before final acceptance; it is not counted as a passing gate. After that correction, the final source was frozen for all reported final gates. Existing conditional skips were left unchanged; no new skips or weakened assertions were added.

## Playwright output preservation

Before any browser work, copied the complete `output/playwright/` tree to a private temporary backup, preserving symlinks, and compared the complete path/type/file-SHA256 manifest. 63 entries; manifest digest `2b363f4fa6d08506eb3834af86c419550fb6fc34d11a7af8f5a7d53d3bffe28b`. This includes the pre-existing untracked `opxy-light-20260930/` files.

Browser specs overwrote five tracked screenshots there during execution. They were restored from the backup, along with the full tree; final per-path file SHA256 hashes and entry types match the original manifest exactly. Nothing under `output/` was staged or committed. Independent final verification repeated the comparison successfully after the entire browser sequence ended; digest `2b363f4fa6d08506eb3834af86c419550fb6fc34d11a7af8f5a7d53d3bffe28b`. Final Git status has no tracked output changes.

## Files changed

- `eslint.config.js`
- `src/components/library/LibraryPage.tsx`
- `src/components/multisample/VirtualMidiKeyboard.tsx`
- `src/hooks/useWebMidi.ts`
- `src/test/components/LibraryPage.test.tsx`
- `src/test/utils/audio.test.ts`
- `src/test/utils/floatPcmExport.test.ts`
- `src/test/utils/libraryBatchExport.test.ts`
- `src/test/utils/libraryUtils.test.ts`
- `src/utils/aiffExport.ts`
- `src/utils/audio.ts`
- `src/utils/audioFormats.ts`
- `src/utils/deviceExportPreflight.ts`
- `src/utils/exportPlanning.ts`
- `src/utils/libraryBatchExport.ts`
- `src/utils/patchGeneration.ts`
- `src/utils/pcmQuantisation.ts`
- `src/utils/wavExport.ts`
- `tests/e2e/export-workflow.spec.ts`
- `docs/landing/N5bd-report.md` (this report)

## Boundaries and handoff

- Required cold cross-family SPEC/STANDARDS reviews remain with the lead; no child or other model CLI was started. Review the integrated diff from `88fb5e7`, including the sanctioned assertion replacement above.
- No device acceptance is claimed. No snapshots were edited or regenerated. Visual gate passed all 12 screenshots, so no baseline disposition is needed.
- Max/MSP RAG was called before the audio conversion implementation, per the supplied audio-DSP guidance. It withheld its answer because it could not confirm names in its generated response; no usable reference answer was returned. GRAPH's exact numerical contract was the implementation authority. No Max object was used. No current library/API documentation lookup was needed for this scoped arithmetic/application-logic task.
- Vault Home and Agent guide were read. No matching OP-PatchStudio project page exists in the guide; vault changes are outside this delegated source/test/config/report scope and remain with the lead.
