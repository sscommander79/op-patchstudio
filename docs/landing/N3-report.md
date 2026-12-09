# N3 — remove Devices workspace and OP-XY handoff

Base: `9845ef224848163382baa806b131ea1363d9899d`, branch `harness/studio-landing`.

**Worker outcome:** implementation complete; G-local, formatting, full Chromium, all four workflow functional profiles and all protected suites PASS. Visual gate FAILS on the 12 expected removal diffs listed below. Cold SPEC/STANDARDS reviews and CI baseline refresh remain lead-owned; no final N3 acceptance or hardware acceptance is claimed.

Implementation worker; lead owns cold SPEC/STANDARDS review, STATUS, CI baseline refresh and integration. No push, snapshot or workflow edit authorized. Pre-existing untracked `output/playwright/opxy-light-20260930/` is preserved.

## Pre-deletion consumer audit

Captured before any deletion. Tracked text search across src/, tests/, scripts/, .github/, root Vite/Playwright/TypeScript/ESLint/package configs and docs/ excluding docs/verification. Patterns include every exported symbol from all five removed source files, every removed basename, workspace route, UI labels, CSS selectors and NINA. Unmatched paths/symbols have no consumers in this search. General input devices, auto-sampling profiles and shared routeLease/browserSession remain. Each match below is old file:line → action; historical graph/reports remain evidence.

Removed-file inventory:

- `src/components/devices/DevicesWorkspace.tsx`
- `src/components/devices/useDevicesWorkspace.ts`
- `src/midi/ninaProfile.ts`
- `src/midi/ccProfile.ts`
- `src/midi/deviceSetup.ts`
- `src/test/midi/ninaProfile.test.ts`
- `src/test/midi/ccProfile.test.ts`
- `src/test/midi/deviceSetup.test.ts`
- `src/test/components/DevicesWorkspace.test.tsx`
- `tests/e2e/devices-workspace.spec.ts`
- `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md`
- `docs/verification/nina-devices-hardware-acceptance.md`
- `docs/verification/nina-devices-release-evidence.md`
- `.planning/OPXY-HANDOFF-2026-10-02.md`

Exported-symbol inventory: `DevicesWorkspaceProps`, `DevicesWorkspace`, `DevicesMidiSession`, `DevicesSetupStore`, `DevicesWorkspaceStatus`, `HardwareObservation`, `UseDevicesWorkspaceOptions`, `useDevicesWorkspace`, `NINA_PROFILE`, `NinaParameterId`, `NinaDesiredValues`, `NinaValuesValidation`, `validateNinaValues`, `buildNinaCc`, `CUSTOM_CC_PROFILE_ID`, `CcProfileId`, `CcSlot`, `createCcSlots`, `slotsFromLegacyNina`, `validateCcSlots`, `buildCcMessage`, `DEVICE_SETUP_STORAGE_KEY`, `DeviceSetup`, `CustomDeviceSetup`, `StoredDeviceSetup`, `parseDeviceSetup`, `serializeDeviceSetup`, `DeviceSetupStore`.

| Old consumer | Action | Matched content |
| --- | --- | --- |
| `docs/design-system/studio-launch-contract.md:13` | Remove workspace entry/pointer; retain surviving design/history | `- One navigation landmark, **Workspace:** Overview · Library · Transfer · Devices, all on one row at desktop. No Tools row or Create navigation tab. Guided setup remains accessible through card links and the existing create route.` |
| `docs/design-system/studio-launch-contract.md:25` | Remove workspace entry/pointer; retain surviving design/history | `&#124; &#96;#/studio/devices&#96; &#124; Devices (External gear) &#124;` |
| `docs/design-system/studio-launch-contract.md:33` | Remove workspace entry/pointer; retain surviving design/history | `3. The External gear strip.` |
| `docs/design-system/studio-launch-contract.md:53` | Remove workspace entry/pointer; retain surviving design/history | `- **External gear strip:**` |
| `docs/design-system/studio-launch-contract.md:55` | Remove workspace entry/pointer; retain surviving design/history | `- One button, named "External gear Open devices", that routes to Devices.` |
| `docs/design-system/studio-launch-contract.md:64` | Remove workspace entry/pointer; retain surviving design/history | `5. External gear` |
| `docs/landing/GRAPH.md:27` | Retain historical/contract evidence | `- Remove from product: NINA Devices workspace. **Retain** shared MIDI infrastructure: &#96;src/midi/routeLease.ts&#96; and &#96;src/midi/browserSession.ts&#96; (used by auto-sampling and stem capture).` |
| `docs/landing/GRAPH.md:42` | Retain historical/contract evidence | `Deletion exception (the only one): a test may be deleted when its sole subject is either code this plan removes (N3's Devices workspace) or a capability N1 classifies as an **intentional removal** with recorded evidence. Each such test is listed with the removed code or capability it covered and the evidence, and the reviewer approves the list. In a test that also covers surviving behaviour, only the assertions about the removed subject may go; every surviving-behaviour assertion is kept.` |
| `docs/landing/GRAPH.md:64` | Retain historical/contract evidence | `&#124; N3 &#124; Remove NINA Devices workspace + OP-XY handoff notes &#124; X-SOL-BUILD &#124; Gated (deletion) &#124;` |
| `docs/landing/GRAPH.md:89` | Retain historical/contract evidence | `**N3** — Before deleting: a consumer audit (grep across &#96;src/&#96;, &#96;tests/&#96;, &#96;scripts/&#96;, &#96;.github/&#96;, configs, docs) for every file to be removed, recorded in the report. Removed: &#96;src/components/devices/**&#96;, &#96;src/midi/{ninaProfile,ccProfile,deviceSetup}.ts&#96; and their tests, the Devices nav button and lazy import in &#96;StudioShell&#96;, Devices e2e specs, NINA plans/docs, &#96;.planning/OPXY-HANDOFF-2026-10-02.md&#96;.` |
| `docs/landing/N1-report.md:484` | Retain historical/contract evidence | `Start HEAD and branch verified as assigned. Radio nondeterminism: StudioShell.tsx route focus effect schedules heading.focus in requestAnimationFrame; the test previously focused Devices immediately after DOMContentLoaded, so the pending navigation focus could steal focus during tabbing. The test now waits for the exact overview h1 to be focused before setting up the original tab-order assertions. No assertion removed, no timeout changed. Production Chromium repeat-each=20: **20 passed (5.3s)**, exit 0.` |
| `docs/landing/N1-report.md:990` | Retain historical/contract evidence | `- Scheduled-only follow-ups remain exactly under the lead's STATUS disposition: Firefox closed-details transitions; WebKit local Tab policy; Devices 200% overflow; mobile approved-journey pad count; mobile appearance outline; mobile exhaustive table/modal cases absent from the functional gate. Full non-Chromium suites were not rerun in this continuation. No assertion behind a skipped or historical stopped case is newly claimed accepted.` |
| `docs/landing/STATUS.md:109` | Retain historical/contract evidence | `- the 390px/200% overflow in &#96;devices-no-device&#96; (the Devices workspace is removed in N3);` |
| `docs/superpowers/plans/2026-09-05-auto-multisampling.md:35` | Remove workspace entry/pointer; retain surviving design/history | `User selects one NINA patch and checks a one-note recording through Digitakt II, then a short range and OP-XY transfer/playback. Repeat with one Ableton stock synth through configured virtual routes. Listen for attack truncation, tail overlap, pitch/root errors and clipping. Direct upload and wider automation remain outside this first version.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:1` | Delete with removed subject | `# NINA Devices Workspace Implementation Plan` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:5` | Delete with removed subject | `**Goal:** Add a NINA-first Devices workspace that sends a deliberately chosen, validated CC message to exactly one selected MIDI output and stores only computer-side setups.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:7` | Delete with removed subject | `**Architecture:** Keep Web MIDI transport in a small framework-neutral native browser service, with a separate route-lease registry shared by Devices, autosampling, and OP-XY stem capture. Keep NINA’s CC map and setup parsing pure and typed; the React workspace consumes those interfaces and persists only its own versioned local-storage record. No device state is inferred from input monitoring or a saved port ID.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:11` | Delete with removed subject | `**Spec:** &#96;/Users/stevencommander/Documents/ChatGPT/OPXY/outputs/patchstudio-devices-design-2026-09-21.md&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:17` | Delete with removed subject | `- Devices sends only validated channel-voice CC messages to one explicit, connected selected output. Never broadcast, infer a destination, send while loading/saving/importing, or silently retarget after a reconnect.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:18` | Delete with removed subject | `- Scope is NINA CC 7, 28, 29, and 30 on a user-selected layer channel 1–16. Do not add SysEx, OP-XY writable settings, Moonwind, profiles from third parties, a desktop wrapper, or a backend.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:19` | Delete with removed subject | `- NINA inbound MIDI is observational only: never relay it to an output. The physical check requires the user to set NINA MIDI Echo Filter to **Echo Filter**, not **Filter All**, before sending.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:20` | Delete with removed subject | `- Devices preferences, drafts, setup documents, monitor history, and hardware-check notes are separate from AppContext recovery, project, library, preset, and audio serialization.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:21` | Delete with removed subject | `- Capture owns a selected route while it is running; Devices cannot steal that lease. A capture start wins after a currently queued bounded Devices message finishes.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:27` | Delete with removed subject | `- Channel one must encode as status &#96;0xB0&#96;, channel sixteen as &#96;0xBF&#96;, and every NINA controller must use its documented byte; cover in Tasks 2 and 3.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:30` | Delete with removed subject | `- Devices must stay locked for the whole autosampling/stem lifecycle, including error, cancel, unmount, and disconnected output; cover in Tasks 1 and 6.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:40` | Delete with removed subject | `&#124; &#96;src/midi/ninaProfile.ts&#96; &#124; Static, versioned NINA CC metadata and pure CC byte validation. &#124;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:41` | Delete with removed subject | `&#124; &#96;src/midi/deviceSetup.ts&#96; &#124; Versioned computer-side setup schema, strict parse/serialize, and separate storage adapter. &#124;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:42` | Delete with removed subject | `&#124; &#96;src/components/devices/DevicesWorkspace.tsx&#96; &#124; Profile selection, connection UI, NINA controls, setup actions, monitor, and human check card. &#124;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:43` | Delete with removed subject | `&#124; &#96;src/components/devices/useDevicesWorkspace.ts&#96; &#124; React lifecycle adapter around session, setup storage, slider coalescing, and display state. &#124;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:44` | Delete with removed subject | `&#124; &#96;src/components/common/StudioShell.tsx&#96; &#124; Adds Devices as a top-level tool without changing editor/recovery behavior. &#124;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:48` | Delete with removed subject | `&#124; &#96;src/test/components/DevicesWorkspace.test.tsx&#96; &#124; User-facing safety and no-send behavior. &#124;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:49` | Delete with removed subject | `&#124; &#96;tests/e2e/devices-workspace.spec.ts&#96; &#124; Chromium navigation and simulated MIDI workflow. &#124;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:187` | Delete with removed subject | `Record the test output and ensure no test imports &#96;useWebMidi&#96; for Devices sends.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:189` | Delete with removed subject | `### Task 3: Static NINA Profile and CC Encoding` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:192` | Delete with removed subject | `- Create: &#96;src/midi/ninaProfile.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:193` | Delete with removed subject | `- Test: &#96;src/test/midi/ninaProfile.test.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:197` | Delete with removed subject | `- Produces: &#96;NINA_PROFILE&#96;, &#96;NinaParameterId&#96;, &#96;NinaDesiredValues&#96;, &#96;validateNinaValues(values)&#96;, &#96;buildNinaCc(parameter, channel, value)&#96;.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:202` | Delete with removed subject | `import { buildNinaCc, NINA_PROFILE } from '../../midi/ninaProfile';` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:206` | Delete with removed subject | `] as const)('encodes documented NINA %s CC', (id, controller) => {` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:207` | Delete with removed subject | `expect(buildNinaCc(id, 16, 127)).toEqual({ channel: 16, controller, value: 127, label: NINA_PROFILE.parameters[id].label });` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:211` | Delete with removed subject | `expect(() => buildNinaCc('cutoff', 0, 64)).toThrow(/1 to 16/);` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:212` | Delete with removed subject | `expect(() => buildNinaCc('cutoff', 1, 128)).toThrow(/0 to 127/);` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:218` | Delete with removed subject | `Run: &#96;npm test -- src/test/midi/ninaProfile.test.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:225` | Delete with removed subject | `export const NINA_PROFILE = {` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:226` | Delete with removed subject | `id: 'melbourne-instruments-nina', version: 1, label: 'Melbourne Instruments NINA',` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:240` | Delete with removed subject | `Run: &#96;npm test -- src/test/midi/ninaProfile.test.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:246` | Delete with removed subject | `Record a direct mapping table (label, CC, allowed range) in the feature handoff for reviewer comparison with the NINA manual.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:251` | Delete with removed subject | `- Create: &#96;src/midi/deviceSetup.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:252` | Delete with removed subject | `- Test: &#96;src/test/midi/deviceSetup.test.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:255` | Delete with removed subject | `- Consumes: &#96;NINA_PROFILE&#96; and &#96;NinaDesiredValues&#96; from Task 3.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:256` | Delete with removed subject | `- Produces: &#96;DeviceSetup&#96;, &#96;parseDeviceSetup(json)&#96;, &#96;serializeDeviceSetup(setup)&#96;, &#96;DeviceSetupStore.load()&#96;, &#96;DeviceSetupStore.save(setups)&#96;.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:261` | Delete with removed subject | `it('accepts only the exact v1 NINA computer-side setup shape', () => {` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:262` | Delete with removed subject | `const setup = parseDeviceSetup(JSON.stringify(validNinaSetup));` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:263` | Delete with removed subject | `expect(setup.outputHint).toEqual({ id: 'old-id', name: 'NINA MIDI' });` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:273` | Delete with removed subject | `expect(() => parseDeviceSetup(JSON.stringify(input))).toThrow();` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:274` | Delete with removed subject | `expect(new DeviceSetupStore(storage).load()).toEqual([validNinaSetup]);` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:280` | Delete with removed subject | `Run: &#96;npm test -- src/test/midi/deviceSetup.test.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:287` | Delete with removed subject | `export const DEVICE_SETUP_STORAGE_KEY = 'op-patchstudio.devices.setups.v1';` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:288` | Delete with removed subject | `export type DeviceSetup = {` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:289` | Delete with removed subject | `schemaVersion: 1; profileId: typeof NINA_PROFILE.id; profileVersion: 1;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:291` | Delete with removed subject | `channel: number; desired: NinaDesiredValues; createdAt: string; updatedAt: string;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:299` | Delete with removed subject | `Run: &#96;npm test -- src/test/midi/deviceSetup.test.ts src/test/midi/ninaProfile.test.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:307` | Delete with removed subject | `### Task 5: Devices Workspace UI` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:310` | Delete with removed subject | `- Create: &#96;src/components/devices/useDevicesWorkspace.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:311` | Delete with removed subject | `- Create: &#96;src/components/devices/DevicesWorkspace.tsx&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:312` | Delete with removed subject | `- Create: &#96;src/test/components/DevicesWorkspace.test.tsx&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:316` | Delete with removed subject | `- Consumes: session from Task 2, NINA profile from Task 3, and setup store from Task 4.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:317` | Delete with removed subject | `- Produces: a standalone &#96;<DevicesWorkspace />&#96; and a &#96;Devices&#96; StudioShell destination; it does not modify &#96;AppContext&#96;.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:323` | Delete with removed subject | `render(<DevicesWorkspace session={fakeSession()} store={memoryStore()} />);` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:331` | Delete with removed subject | `// Enable; select only NINA; choose channel 2; set 64; click Send Cutoff.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:342` | Delete with removed subject | `Run: &#96;npm test -- src/test/components/DevicesWorkspace.test.tsx&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:357` | Delete with removed subject | `Render: an unsupported-browser state; NINA as the only enabled profile; output and optional input selectors; channel 1–16; desired-value sliders/number inputs; a 100-event outgoing/incoming monitor; named save/export/import/apply actions; and a hardware-test card. Label values as **computer-side desired values**. &#96;Apply&#96; must first show the exact four messages and require a second explicit confirmation before sequential sends. Loading, selecting, importing, saving, renaming, deleting, changing profile, or changing a port must never invoke &#96;sendCc&#96;.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:361` | Delete with removed subject | `Add Devices to the StudioShell tools navigation. It must mount independently of editor &#96;MainTabs&#96; and never dispatch a recovery/project action.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:365` | Delete with removed subject | `Run: &#96;npm test -- src/test/components/DevicesWorkspace.test.tsx src/test/midi/browserSession.test.ts src/test/midi/deviceSetup.test.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:371` | Delete with removed subject | `Open the workspace in a development browser with no hardware attached. Confirm the initial page is a no-permission, no-send state and the Devices route can be exited without affecting the existing editor.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:390` | Delete with removed subject | `// Trigger cancel with deferred dispose; assert Devices cannot acquire until dispose resolves.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:408` | Delete with removed subject | `if (!lease) throw new Error('This MIDI output is busy with Devices or track capture.');` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:416` | Delete with removed subject | `Use the same pattern for &#96;stem-capture&#96;. Keep the existing &#96;WebMidi&#96; and native stem send implementations otherwise unchanged. Acquire only after output validation and before &#96;AutoSampler&#96;/&#96;StemCaptureEngine&#96; can emit a byte. Retain the lease through cancel, error, disconnect, visibility shutdown, and component unmount until the existing asynchronous cleanup finishes. Do not make Devices take a long-lived lease merely because its page is open.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:426` | Delete with removed subject | `Manually exercise a synthetic capture and synthetic stem run in the test harness; record that a Devices send is denied only while the same output route is owned.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:431` | Delete with removed subject | `- Create: &#96;tests/e2e/devices-workspace.spec.ts&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:432` | Delete with removed subject | `- Create: &#96;docs/verification/nina-devices-hardware-acceptance.md&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:433` | Delete with removed subject | `- Modify: &#96;README.md&#96; only if the existing supported-browser section needs a one-sentence Devices note.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:437` | Delete with removed subject | `- Produces: reproducible Chromium behavior coverage and a human-only NINA evidence packet.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:442` | Delete with removed subject | `test('Devices is no-send until explicit enable/select/action and rejects stale output', async ({ page }) => {` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:444` | Delete with removed subject | `await page.getByRole('button', { name: 'Devices' }).click();` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:447` | Delete with removed subject | `// Inject deterministic fake MIDI before Enable, select NINA, use channel 16, send Cutoff 64.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:455` | Delete with removed subject | `Run: &#96;npx playwright test tests/e2e/devices-workspace.spec.ts --project=chromium&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:461` | Delete with removed subject | `Keep the browser fake behind the existing Playwright test setup, never in production code. Cover navigation, no permission on mount, no output on setup import/load/save, exact single-output CC bytes, locked output, stale disconnect, and monitor observability. Write the hardware packet with these checkboxes: selected NINA output; actual layer channel; Echo Filter is **Echo Filter**; test Cutoff 64 then Resonance/Drive/Patch Volume; verify no second connected device changes; verify capture locks/unlocks same route; verify disconnect/reconnect cannot retarget. Include fields for firmware, browser/version, timestamp, output name, result, and user-observed outcome.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:465` | Delete with removed subject | `Run: &#96;npx playwright test tests/e2e/devices-workspace.spec.ts --project=chromium&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:471` | Delete with removed subject | `Do not mark NINA hardware-accepted until the user runs and records every hardware checkbox. A passing fake browser test is not physical-device proof.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:476` | Delete with removed subject | `- Create: &#96;docs/verification/nina-devices-release-evidence.md&#96;` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:496` | Delete with removed subject | `Give Astra a read-only prompt: “Audit the NINA Devices diff against the design spec. Focus on Web MIDI permissions/SysEx, port identity, selected-output-only sends, channel bytes, setup parser, listener disposal, lease release, and recovery-state isolation. Return severity, evidence path/line, reproduction, and minimal fix; do not edit.”` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:498` | Delete with removed subject | `Give Genspark Claw a read-only prompt only after the user explicitly authorizes source sharing: “Independently inspect the bounded Devices diff and tests. Compare NINA CC 7/28/29/30 and Echo Filter guidance with manufacturer/browser sources; identify protocol, UX-safety, and acceptance-test gaps; cite sources; do not modify, install, or access credentials.” If source sharing is not authorized, give it the public design plus a redacted interface/test summary and label the result protocol-only.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:506` | Delete with removed subject | `Attach the completed NINA hardware packet or mark the final verdict **SOFTWARE READY — HARDWARE ACCEPTANCE PENDING**. Only use **NINA PROFILE ACCEPTED** when all automated gates, review disposition, and every physical checkbox pass.` |
| `docs/superpowers/plans/2026-09-21-nina-devices-workspace.md:514` | Delete with removed subject | `**Type consistency:** &#96;RouteLeaseRegistry&#96; is introduced in Task 1 and consumed by Task 2/6; &#96;BrowserMidiSession.sendCc&#96; consumes the &#96;buildNinaCc&#96;-compatible &#96;{channel, controller, value, label}&#96; shape; &#96;DeviceSetup&#96; owns &#96;NinaDesiredValues&#96;; the React workspace is the only consumer of setup/session display state.` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:16` | Remove workspace entry/pointer; retain surviving design/history | `- NINA remains an unvalidated test device; do not make claims that a generic external-synth mapping workflow works or has been tested.` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:27` | Remove workspace entry/pointer; retain surviving design/history | `- Confirm every Start, setup, library, transfer, editor, recorder, help, and Devices navigation path still reaches the exact existing underlying workflow.` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:138` | Remove workspace entry/pointer; retain surviving design/history | `## Task 5: Give Devices a visual-only alignment pass and complete whole-product QA` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:142` | Remove workspace entry/pointer; retain surviving design/history | `- Do not modify: &#96;src/components/devices/DevicesWorkspace.tsx&#96;` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:143` | Remove workspace entry/pointer; retain surviving design/history | `- Do not modify: &#96;src/components/devices/useDevicesWorkspace.ts&#96;` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:145` | Remove workspace entry/pointer; retain surviving design/history | `- Do not modify: &#96;src/midi/deviceSetup.ts&#96;` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:146` | Remove workspace entry/pointer; retain surviving design/history | `- Do not modify: &#96;src/midi/ninaProfile.ts&#96;` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:148` | Remove workspace entry/pointer; retain surviving design/history | `- Modify only presentation assertions: &#96;tests/e2e/devices-workspace.spec.ts&#96;` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:151` | Remove workspace entry/pointer; retain surviving design/history | `- [ ] **Step 1: Add a non-sending Devices presentation check.**` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:152` | Remove workspace entry/pointer; retain surviving design/history | `- Extend &#96;devices-workspace.spec.ts&#96; using its existing fake/session setup to confirm Devices remains labeled NINA-specific, no MIDI action occurs merely from opening it, and disabled/connected/error visual states are driven by the existing state rather than fabricated dashboard telemetry.` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:155` | Remove workspace entry/pointer; retain surviving design/history | `- [ ] **Step 2: Style Devices only through existing selectors.**` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:161` | Remove workspace entry/pointer; retain surviving design/history | `- Run &#96;npx playwright test tests/e2e/studio-shell.spec.ts tests/e2e/studio-workspace.spec.ts tests/e2e/drum-pad-access.spec.ts tests/e2e/devices-workspace.spec.ts&#96;.` |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:165` | Remove workspace entry/pointer; retain surviving design/history | `- Capture screenshots at desktop (1440px+) and mobile (390px) for Start, source/setup, drum loaded/empty pads, Library, transfer, and Devices disabled/connected test fixture state.` |
| `docs/superpowers/specs/2026-09-05-auto-multisampling-design.md:3` | Retain auto-sampling design; NINA is a routing example, not the removed workspace | `The user approved staged automatic capture for NINA through Digitakt II and Ableton stock instruments through virtual MIDI/audio routing. Build in the existing isolated codex/studio-upgrade worktree. No commits, pushes, direct device transfers, account changes or real hardware automation during development.` |
| `docs/superpowers/specs/2026-09-05-auto-multisampling-design.md:17` | Retain auto-sampling design; NINA is a routing example, not the removed workspace | `Save only nonsensitive routing/settings preferences for named NINA/Digitakt II and Ableton profiles; storage failure cannot prevent capture. Device IDs may change, so unresolved devices require selection. No automatic permission requests on profile load. Explain NINA USB-C MIDI plus stereo audio via Digitakt II; Ableton uses an external MIDI route and virtual audio input, not browser plug-in hosting. Preset export uses existing tools; physical OP-XY transfer/listening remains a user validation step.` |
| `docs/superpowers/specs/2026-09-05-auto-multisampling-design.md:21` | Retain auto-sampling design; NINA is a routing example, not the removed workspace | `Meaningful deterministic tests cover MIDI order/root mapping, readiness, release capture, cancellation at every asynchronous boundary, disconnect/error/missing take, invalid ranges/capacity, silent/clipped warnings and retry preservation. Component coverage verifies review integration, unchanged manual/drum paths, no project mutation before Apply, and one Undo. A production Chromium proof replaces only external MIDI/audio devices with explicit synthetic fixtures and exercises the actual worklet and UI; it must never fall back to physical inputs. Existing recorder tests plus full type/lint/unit/build gates run once after implementation. No claim of NINA/Ableton/OP-XY hardware success without measured device evidence.` |
| `docs/superpowers/specs/2026-09-22-studio-system-visual-design.md:62` | Remove workspace entry/pointer; retain surviving design/history | `4. **External gear** may be promoted as a visual entry only to the existing Devices workspace. It must not introduce generic CC-mapping behavior or represent it as tested.` |
| `docs/superpowers/specs/2026-09-22-studio-system-visual-design.md:77` | Remove workspace entry/pointer; retain surviving design/history | `### Devices and recording` |
| `docs/superpowers/specs/2026-09-22-studio-system-visual-design.md:79` | Remove workspace entry/pointer; retain surviving design/history | `The existing Devices and recording surfaces may receive Studio System styling but no new MIDI message, mapping, setup persistence, profile, route lease, hardware test, or recording behavior. A black signal display is allowed only for real observed connection/recording state. Before the user completes a separate MIDI mapping test, no component may present a generic device mapping as verified.` |
| `docs/superpowers/specs/2026-09-22-studio-system-visual-design.md:117` | Remove workspace entry/pointer; retain surviving design/history | `7. Devices shows only actual state; no generic MIDI mapping is displayed as tested before user acceptance.` |
| `playwright.recording-device.config.ts:11` | Inspect; preserve unrelated MIDI/audio/device behavior | `globalSetup:'./tests/e2e/recordingFakeDeviceSetup.ts',` |
| `playwright.stem-recording.config.ts:5` | Inspect; preserve unrelated MIDI/audio/device behavior | `testDir:'./tests/e2e',testMatch:['stem-recording-device.spec.ts'],globalSetup:'./tests/e2e/recordingFakeDeviceSetup.ts',workers:1,retries:0,reporter:'list',` |
| `src/audio/recording/captureSession.ts:43` | Inspect; preserve unrelated MIDI/audio/device behavior | `mediaDevices: MediaDevices;` |
| `src/audio/recording/captureSession.ts:144` | Inspect; preserve unrelated MIDI/audio/device behavior | `if (!this.deps.mediaDevices?.enumerateDevices) return [];` |
| `src/audio/recording/captureSession.ts:146` | Inspect; preserve unrelated MIDI/audio/device behavior | `const devices = await this.deps.mediaDevices.enumerateDevices();` |
| `src/audio/recording/captureSession.ts:171` | Inspect; preserve unrelated MIDI/audio/device behavior | `stream = await this.deps.mediaDevices.getUserMedia({` |
| `src/audio/recording/stemBrowser.ts:21` | Inspect; preserve unrelated MIDI/audio/device behavior | `audio: !!navigator.mediaDevices?.getUserMedia,` |
| `src/audio/recording/stemBrowser.ts:38` | Inspect; preserve unrelated MIDI/audio/device behavior | `if (!navigator.mediaDevices?.enumerateDevices) return [];` |
| `src/audio/recording/stemBrowser.ts:39` | Inspect; preserve unrelated MIDI/audio/device behavior | `const devices = await navigator.mediaDevices.enumerateDevices();` |
| `src/components/common/AutoSamplingPanel.tsx:24` | Retain auto-sampling routing profile/input devices | `audioDevices?: AudioDevice[];` |
| `src/components/common/AutoSamplingPanel.tsx:208` | Retain auto-sampling routing profile/input devices | `audioDevices = [],` |
| `src/components/common/AutoSamplingPanel.tsx:305` | Retain auto-sampling routing profile/input devices | `if (!audioDevices.length) return;` |
| `src/components/common/AutoSamplingPanel.tsx:306` | Retain auto-sampling routing profile/input devices | `if (audioDevices.some((device) => device.deviceId === desired)) onAudioDeviceChange(desired);` |
| `src/components/common/AutoSamplingPanel.tsx:312` | Retain auto-sampling routing profile/input devices | `}, [audioDeviceId, audioDevices, onAudioDeviceChange]);` |
| `src/components/common/AutoSamplingPanel.tsx:465` | Retain recording; remove obsolete workspace name from busy message only | `if (!lease) throw new Error('This MIDI output is busy with Devices or track capture.');` |
| `src/components/common/AutoSamplingPanel.tsx:662` | Retain auto-sampling routing profile/input devices | `audioDevices.some((device) => device.deviceId === route.audioDeviceId)` |
| `src/components/common/AutoSamplingPanel.tsx:723` | Retain auto-sampling routing profile/input devices | `{audioDevices.map((device) => (` |
| `src/components/common/MidiDeviceSelector.tsx:63` | Inspect; preserve unrelated MIDI/audio/device behavior | `const { state, initialize, refreshDevices } = useWebMidi();` |
| `src/components/common/MidiDeviceSelector.tsx:77` | Inspect; preserve unrelated MIDI/audio/device behavior | `refreshDevices();` |
| `src/components/common/MidiDeviceSelector.tsx:82` | Inspect; preserve unrelated MIDI/audio/device behavior | `const filteredDevices = state.devices.filter((device) => {` |
| `src/components/common/MidiDeviceSelector.tsx:88` | Inspect; preserve unrelated MIDI/audio/device behavior | `const inputDevices = filteredDevices.filter((d) => d.type === 'input');` |
| `src/components/common/MidiDeviceSelector.tsx:89` | Inspect; preserve unrelated MIDI/audio/device behavior | `const outputDevices = filteredDevices.filter((d) => d.type === 'output');` |
| `src/components/common/MidiDeviceSelector.tsx:278` | Inspect; preserve unrelated MIDI/audio/device behavior | `<span>{filteredDevices.length} connected</span>` |
| `src/components/common/MidiDeviceSelector.tsx:280` | Inspect; preserve unrelated MIDI/audio/device behavior | `onClick={refreshDevices}` |
| `src/components/common/MidiDeviceSelector.tsx:311` | Inspect; preserve unrelated MIDI/audio/device behavior | `{filteredDevices.length === 0 ? (` |
| `src/components/common/MidiDeviceSelector.tsx:331` | Inspect; preserve unrelated MIDI/audio/device behavior | `{/* Input Devices */}` |
| `src/components/common/MidiDeviceSelector.tsx:332` | Inspect; preserve unrelated MIDI/audio/device behavior | `{inputDevices.length > 0 && (` |
| `src/components/common/MidiDeviceSelector.tsx:344` | Inspect; preserve unrelated MIDI/audio/device behavior | `{inputDevices.map((device) => (` |
| `src/components/common/MidiDeviceSelector.tsx:350` | Inspect; preserve unrelated MIDI/audio/device behavior | `{/* Output Devices */}` |
| `src/components/common/MidiDeviceSelector.tsx:351` | Inspect; preserve unrelated MIDI/audio/device behavior | `{outputDevices.length > 0 && (` |
| `src/components/common/MidiDeviceSelector.tsx:363` | Inspect; preserve unrelated MIDI/audio/device behavior | `{outputDevices.map((device) => (` |
| `src/components/common/RecordingModal.tsx:96` | Inspect; preserve unrelated MIDI/audio/device behavior | `const [devices, setDevices] = useState<Array<{ deviceId: string; label: string }>>([]),` |
| `src/components/common/RecordingModal.tsx:158` | Inspect; preserve unrelated MIDI/audio/device behavior | `!!navigator.mediaDevices?.getUserMedia &&` |
| `src/components/common/RecordingModal.tsx:253` | Inspect; preserve unrelated MIDI/audio/device behavior | `void navigator.mediaDevices` |
| `src/components/common/RecordingModal.tsx:254` | Inspect; preserve unrelated MIDI/audio/device behavior | `?.enumerateDevices?.()` |
| `src/components/common/RecordingModal.tsx:257` | Inspect; preserve unrelated MIDI/audio/device behavior | `setDevices(` |
| `src/components/common/RecordingModal.tsx:267` | Inspect; preserve unrelated MIDI/audio/device behavior | `if (generation === generationRef.current) setDevices([]);` |
| `src/components/common/RecordingModal.tsx:271` | Inspect; preserve unrelated MIDI/audio/device behavior | `navigator.mediaDevices?.addEventListener?.('devicechange', refresh);` |
| `src/components/common/RecordingModal.tsx:278` | Inspect; preserve unrelated MIDI/audio/device behavior | `navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);` |
| `src/components/common/RecordingModal.tsx:320` | Inspect; preserve unrelated MIDI/audio/device behavior | `mediaDevices: navigator.mediaDevices,` |
| `src/components/common/RecordingModal.tsx:391` | Inspect; preserve unrelated MIDI/audio/device behavior | `mediaDevices: navigator.mediaDevices,` |
| `src/components/common/RecordingModal.tsx:457` | Inspect; preserve unrelated MIDI/audio/device behavior | `if (generation === generationRef.current && found.length) setDevices(found);` |
| `src/components/common/RecordingModal.tsx:1012` | Inspect; preserve unrelated MIDI/audio/device behavior | `audioDevices={devices}` |
| `src/components/common/StemRecordingModal.tsx:267` | Retain auto-sampling routing profile/input devices | `navigator.mediaDevices?.addEventListener?.('devicechange', changed);` |
| `src/components/common/StemRecordingModal.tsx:272` | Retain auto-sampling routing profile/input devices | `navigator.mediaDevices?.removeEventListener?.('devicechange', changed);` |
| `src/components/common/StemRecordingModal.tsx:311` | Retain auto-sampling routing profile/input devices | `const stream = await navigator.mediaDevices.getUserMedia({ audio: true });` |
| `src/components/common/StemRecordingModal.tsx:395` | Retain recording; remove obsolete workspace name from busy message only | `if (!lease) throw new Error('This MIDI output is busy with Devices or automatic sampling.');` |
| `src/components/common/StemRecordingModal.tsx:417` | Retain auto-sampling routing profile/input devices | `mediaDevices: navigator.mediaDevices,` |
| `src/components/common/StudioShell.tsx:17` | Remove workspace import/prop/route/nav/card/render/context | `import type { DevicesWorkspaceProps } from '../devices/DevicesWorkspace';` |
| `src/components/common/StudioShell.tsx:25` | Remove workspace import/prop/route/nav/card/render/context | `const DevicesWorkspace = lazy(() =>` |
| `src/components/common/StudioShell.tsx:26` | Remove workspace import/prop/route/nav/card/render/context | `import('../devices/DevicesWorkspace').then((module) => ({ default: module.DevicesWorkspace })),` |
| `src/components/common/StudioShell.tsx:58` | Remove workspace import/prop/route/nav/card/render/context | `if (view === 'devices') return '#/studio/devices';` |
| `src/components/common/StudioShell.tsx:371` | Remove workspace import/prop/route/nav/card/render/context | `devicesWorkspaceProps?: DevicesWorkspaceProps;` |
| `src/components/common/StudioShell.tsx:563` | Remove workspace import/prop/route/nav/card/render/context | `? 'Devices'` |
| `src/components/common/StudioShell.tsx:612` | Remove workspace import/prop/route/nav/card/render/context | `Devices` |
| `src/components/common/StudioShell.tsx:794` | Remove workspace import/prop/route/nav/card/render/context | `className="studio-launch-gear"` |
| `src/components/common/StudioShell.tsx:798` | Remove workspace import/prop/route/nav/card/render/context | `<span className="studio-launch-gear-title">` |
| `src/components/common/StudioShell.tsx:799` | Remove workspace import/prop/route/nav/card/render/context | `<strong id="launch-gear-title">External gear</strong>` |
| `src/components/common/StudioShell.tsx:802` | Remove workspace import/prop/route/nav/card/render/context | `<span className="studio-launch-gear-flow" aria-hidden="true">` |
| `src/components/common/StudioShell.tsx:809` | Remove workspace import/prop/route/nav/card/render/context | `<span className="studio-launch-gear-cta" id="launch-gear-cta">` |
| `src/components/common/StudioShell.tsx:810` | Remove workspace import/prop/route/nav/card/render/context | `Open devices<span aria-hidden="true"> →</span>` |
| `src/components/common/StudioShell.tsx:1013` | Remove workspace import/prop/route/nav/card/render/context | `<Suspense fallback={<p>Loading devices…</p>}>` |
| `src/components/common/StudioShell.tsx:1014` | Remove workspace import/prop/route/nav/card/render/context | `<DevicesWorkspace {...devicesWorkspaceProps} />` |
| `src/components/devices/DevicesWorkspace.tsx:3` | Delete with removed subject | `import { DeviceSetupStore } from '../../midi/deviceSetup';` |
| `src/components/devices/DevicesWorkspace.tsx:4` | Delete with removed subject | `import { NINA_PROFILE } from '../../midi/ninaProfile';` |
| `src/components/devices/DevicesWorkspace.tsx:5` | Delete with removed subject | `import { CUSTOM_CC_PROFILE_ID } from '../../midi/ccProfile';` |
| `src/components/devices/DevicesWorkspace.tsx:7` | Delete with removed subject | `useDevicesWorkspace,` |
| `src/components/devices/DevicesWorkspace.tsx:8` | Delete with removed subject | `type DevicesMidiSession,` |
| `src/components/devices/DevicesWorkspace.tsx:9` | Delete with removed subject | `type DevicesSetupStore,` |
| `src/components/devices/DevicesWorkspace.tsx:10` | Delete with removed subject | `} from './useDevicesWorkspace';` |
| `src/components/devices/DevicesWorkspace.tsx:12` | Delete with removed subject | `export type DevicesWorkspaceProps = {` |
| `src/components/devices/DevicesWorkspace.tsx:13` | Delete with removed subject | `session?: DevicesMidiSession;` |
| `src/components/devices/DevicesWorkspace.tsx:14` | Delete with removed subject | `store?: DevicesSetupStore;` |
| `src/components/devices/DevicesWorkspace.tsx:43` | Delete with removed subject | `export function DevicesWorkspace({` |
| `src/components/devices/DevicesWorkspace.tsx:47` | Delete with removed subject | `}: DevicesWorkspaceProps) {` |
| `src/components/devices/DevicesWorkspace.tsx:48` | Delete with removed subject | `const [session] = useState<DevicesMidiSession>(() => providedSession ?? new BrowserMidiSession());` |
| `src/components/devices/DevicesWorkspace.tsx:49` | Delete with removed subject | `const [store] = useState<DevicesSetupStore>(() => providedStore ?? new DeviceSetupStore());` |
| `src/components/devices/DevicesWorkspace.tsx:51` | Delete with removed subject | `const { state, actions } = useDevicesWorkspace({ session, store, supported });` |
| `src/components/devices/DevicesWorkspace.tsx:76` | Delete with removed subject | `<div className="studio-devices-workspace">` |
| `src/components/devices/DevicesWorkspace.tsx:78` | Delete with removed subject | `<h1>Devices</h1>` |
| `src/components/devices/DevicesWorkspace.tsx:122` | Delete with removed subject | `if (event.target.value === CUSTOM_CC_PROFILE_ID) setMappingOpen(true);` |
| `src/components/devices/DevicesWorkspace.tsx:125` | Delete with removed subject | `<option value={NINA_PROFILE.id}>{NINA_PROFILE.label}</option>` |
| `src/components/devices/DevicesWorkspace.tsx:126` | Delete with removed subject | `<option value={CUSTOM_CC_PROFILE_ID}>Custom external synth</option>` |
| `src/components/devices/DevicesWorkspace.tsx:192` | Delete with removed subject | `Device profile is a template, not detection. {NINA_PROFILE.label} fills in starting CC` |
| `src/components/devices/DevicesWorkspace.tsx:214` | Delete with removed subject | `{state.output?.name ?? 'this MIDI route'}. Devices controls are disabled until capture` |
| `src/components/devices/DevicesWorkspace.tsx:642` | Delete with removed subject | `onClick={() => actions.setHardwareObservation(observation)}` |
| `src/components/devices/useDevicesWorkspace.ts:9` | Delete with removed subject | `type CustomDeviceSetup,` |
| `src/components/devices/useDevicesWorkspace.ts:10` | Delete with removed subject | `type StoredDeviceSetup,` |
| `src/components/devices/useDevicesWorkspace.ts:11` | Delete with removed subject | `type DeviceSetupStore,` |
| `src/components/devices/useDevicesWorkspace.ts:12` | Delete with removed subject | `parseDeviceSetup,` |
| `src/components/devices/useDevicesWorkspace.ts:13` | Delete with removed subject | `serializeDeviceSetup,` |
| `src/components/devices/useDevicesWorkspace.ts:15` | Delete with removed subject | `import { NINA_PROFILE } from '../../midi/ninaProfile';` |
| `src/components/devices/useDevicesWorkspace.ts:17` | Delete with removed subject | `buildCcMessage,` |
| `src/components/devices/useDevicesWorkspace.ts:18` | Delete with removed subject | `createCcSlots,` |
| `src/components/devices/useDevicesWorkspace.ts:19` | Delete with removed subject | `CUSTOM_CC_PROFILE_ID,` |
| `src/components/devices/useDevicesWorkspace.ts:20` | Delete with removed subject | `slotsFromLegacyNina,` |
| `src/components/devices/useDevicesWorkspace.ts:21` | Delete with removed subject | `validateCcSlots,` |
| `src/components/devices/useDevicesWorkspace.ts:22` | Delete with removed subject | `type CcProfileId,` |
| `src/components/devices/useDevicesWorkspace.ts:23` | Delete with removed subject | `type CcSlot,` |
| `src/components/devices/useDevicesWorkspace.ts:26` | Delete with removed subject | `export type DevicesMidiSession = Pick<` |
| `src/components/devices/useDevicesWorkspace.ts:31` | Delete with removed subject | `export type DevicesSetupStore = Pick<DeviceSetupStore, 'load' &#124; 'save'>;` |
| `src/components/devices/useDevicesWorkspace.ts:33` | Delete with removed subject | `export type DevicesWorkspaceStatus = {` |
| `src/components/devices/useDevicesWorkspace.ts:38` | Delete with removed subject | `export type HardwareObservation = 'Confirmed' &#124; 'Not observed' &#124; 'Skip';` |
| `src/components/devices/useDevicesWorkspace.ts:88` | Delete with removed subject | `): StoredDeviceSetup['outputHint'] => {` |
| `src/components/devices/useDevicesWorkspace.ts:100` | Delete with removed subject | `export type UseDevicesWorkspaceOptions = {` |
| `src/components/devices/useDevicesWorkspace.ts:101` | Delete with removed subject | `session: DevicesMidiSession;` |
| `src/components/devices/useDevicesWorkspace.ts:102` | Delete with removed subject | `store: DevicesSetupStore;` |
| `src/components/devices/useDevicesWorkspace.ts:106` | Delete with removed subject | `export function useDevicesWorkspace({ session, store, supported }: UseDevicesWorkspaceOptions) {` |
| `src/components/devices/useDevicesWorkspace.ts:108` | Delete with removed subject | `const [setups, setSetups] = useState<StoredDeviceSetup[]>([]);` |
| `src/components/devices/useDevicesWorkspace.ts:111` | Delete with removed subject | `const [profileId, setProfileId] = useState<CcProfileId>(NINA_PROFILE.id);` |
| `src/components/devices/useDevicesWorkspace.ts:112` | Delete with removed subject | `const [deviceName, setDeviceName] = useState<string>(NINA_PROFILE.label);` |
| `src/components/devices/useDevicesWorkspace.ts:115` | Delete with removed subject | `const [slots, setSlots] = useState<CcSlot[]>(() => createCcSlots(NINA_PROFILE.id));` |
| `src/components/devices/useDevicesWorkspace.ts:116` | Delete with removed subject | `const [status, setStatus] = useState<DevicesWorkspaceStatus &#124; null>(null);` |
| `src/components/devices/useDevicesWorkspace.ts:121` | Delete with removed subject | `const [hardwareObservation, setHardwareObservation] = useState<HardwareObservation &#124; null>(null);` |
| `src/components/devices/useDevicesWorkspace.ts:124` | Delete with removed subject | `NINA_PROFILE.parameters.cutoff.safeTestValue,` |
| `src/components/devices/useDevicesWorkspace.ts:126` | Delete with removed subject | `const setupsRef = useRef<StoredDeviceSetup[]>([]);` |
| `src/components/devices/useDevicesWorkspace.ts:139` | Delete with removed subject | `setHardwareObservation(null);` |
| `src/components/devices/useDevicesWorkspace.ts:237` | Delete with removed subject | `&#124; StoredDeviceSetup[]` |
| `src/components/devices/useDevicesWorkspace.ts:238` | Delete with removed subject | `&#124; ((current: readonly StoredDeviceSetup[]) => StoredDeviceSetup[]),` |
| `src/components/devices/useDevicesWorkspace.ts:294` | Delete with removed subject | `if (id !== NINA_PROFILE.id && id !== CUSTOM_CC_PROFILE_ID) return;` |
| `src/components/devices/useDevicesWorkspace.ts:296` | Delete with removed subject | `setDeviceName(id === NINA_PROFILE.id ? NINA_PROFILE.label : 'External synth');` |
| `src/components/devices/useDevicesWorkspace.ts:297` | Delete with removed subject | `setSlots(createCcSlots(id));` |
| `src/components/devices/useDevicesWorkspace.ts:298` | Delete with removed subject | `setHardwareTestParameterState(id === NINA_PROFILE.id ? 'cc-3' : 'cc-1');` |
| `src/components/devices/useDevicesWorkspace.ts:331` | Delete with removed subject | `(id: string, patch: Partial<CcSlot>) => {` |
| `src/components/devices/useDevicesWorkspace.ts:354` | Delete with removed subject | `validateCcSlots(` |
| `src/components/devices/useDevicesWorkspace.ts:357` | Delete with removed subject | `const result = await session.sendCc(buildCcMessage({ ...slot, value }, resolvedChannel), {` |
| `src/components/devices/useDevicesWorkspace.ts:388` | Delete with removed subject | `validateCcSlots(slots);` |
| `src/components/devices/useDevicesWorkspace.ts:391` | Delete with removed subject | `const message = buildCcMessage(slot, resolvedChannel);` |
| `src/components/devices/useDevicesWorkspace.ts:407` | Delete with removed subject | `const validSlots = validateCcSlots(slots);` |
| `src/components/devices/useDevicesWorkspace.ts:421` | Delete with removed subject | `messages: active.map((slot) => buildCcMessage(slot, resolvedChannel)),` |
| `src/components/devices/useDevicesWorkspace.ts:483` | Delete with removed subject | `let validSlots: CcSlot[];` |
| `src/components/devices/useDevicesWorkspace.ts:485` | Delete with removed subject | `validSlots = validateCcSlots(slots);` |
| `src/components/devices/useDevicesWorkspace.ts:501` | Delete with removed subject | `const nextSetup: CustomDeviceSetup = {` |
| `src/components/devices/useDevicesWorkspace.ts:530` | Delete with removed subject | `setDeviceName(setup.schemaVersion === 1 ? NINA_PROFILE.label : setup.deviceName);` |
| `src/components/devices/useDevicesWorkspace.ts:533` | Delete with removed subject | `? slotsFromLegacyNina(setup.desired)` |
| `src/components/devices/useDevicesWorkspace.ts:536` | Delete with removed subject | `setHardwareTestParameterState(setup.profileId === NINA_PROFILE.id ? 'cc-3' : 'cc-1');` |
| `src/components/devices/useDevicesWorkspace.ts:578` | Delete with removed subject | `const imported = parseDeviceSetup(await file.text());` |
| `src/components/devices/useDevicesWorkspace.ts:604` | Delete with removed subject | `const blob = new Blob([serializeDeviceSetup(setup)], { type: 'application/json' });` |
| `src/components/devices/useDevicesWorkspace.ts:625` | Delete with removed subject | `validateCcSlots(slots);` |
| `src/components/devices/useDevicesWorkspace.ts:653` | Delete with removed subject | `setHardwareObservation(null);` |
| `src/components/devices/useDevicesWorkspace.ts:750` | Delete with removed subject | `setHardwareObservation,` |
| `src/components/drum/DrumKeyboard.tsx:196` | Inspect; preserve unrelated MIDI/audio/device behavior | `const inputDevices = midiState.devices.filter(` |
| `src/components/drum/DrumKeyboard.tsx:199` | Inspect; preserve unrelated MIDI/audio/device behavior | `const isMidiConnected = midiState.isInitialized && inputDevices.length > 0;` |
| `src/components/drum/DrumKeyboardContainer.tsx:62` | Inspect; preserve unrelated MIDI/audio/device behavior | `const { onMidiEvent, state: midiState, refreshDevices } = useWebMidi();` |
| `src/components/drum/DrumKeyboardContainer.tsx:69` | Inspect; preserve unrelated MIDI/audio/device behavior | `refreshDevices();` |
| `src/components/drum/DrumKeyboardContainer.tsx:77` | Inspect; preserve unrelated MIDI/audio/device behavior | `}, [midiState.isInitialized, refreshDevices]);` |
| `src/components/multisample/VirtualMidiKeyboard.tsx:80` | Inspect; preserve unrelated MIDI/audio/device behavior | `const { onMidiEvent, state: midiState, refreshDevices } = useWebMidi();` |
| `src/components/multisample/VirtualMidiKeyboard.tsx:122` | Inspect; preserve unrelated MIDI/audio/device behavior | `refreshDevices();` |
| `src/components/multisample/VirtualMidiKeyboard.tsx:130` | Inspect; preserve unrelated MIDI/audio/device behavior | `}, [midiState.isInitialized, refreshDevices]);` |
| `src/components/multisample/VirtualMidiKeyboard.tsx:133` | Inspect; preserve unrelated MIDI/audio/device behavior | `const inputDevices = midiState.devices.filter(` |
| `src/components/multisample/VirtualMidiKeyboard.tsx:136` | Inspect; preserve unrelated MIDI/audio/device behavior | `const isMidiConnected = midiState.isInitialized && inputDevices.length > 0;` |
| `src/hooks/useWebMidi.ts:20` | Inspect; preserve unrelated MIDI/audio/device behavior | `refreshDevices: () => void;` |
| `src/hooks/useWebMidi.ts:46` | Inspect; preserve unrelated MIDI/audio/device behavior | `const devices = getDevicesFromWebMidi();` |
| `src/hooks/useWebMidi.ts:62` | Inspect; preserve unrelated MIDI/audio/device behavior | `const devices = getDevicesFromWebMidi();` |
| `src/hooks/useWebMidi.ts:77` | Inspect; preserve unrelated MIDI/audio/device behavior | `const devices = getDevicesFromWebMidi();` |
| `src/hooks/useWebMidi.ts:111` | Inspect; preserve unrelated MIDI/audio/device behavior | `const devices = getDevicesFromWebMidi();` |
| `src/hooks/useWebMidi.ts:124` | Inspect; preserve unrelated MIDI/audio/device behavior | `const currentDevices = getDevicesFromWebMidi();` |
| `src/hooks/useWebMidi.ts:128` | Inspect; preserve unrelated MIDI/audio/device behavior | `currentDevices.length !== prev.devices.length &#124;&#124;` |
| `src/hooks/useWebMidi.ts:129` | Inspect; preserve unrelated MIDI/audio/device behavior | `currentDevices.some(` |
| `src/hooks/useWebMidi.ts:137` | Inspect; preserve unrelated MIDI/audio/device behavior | `return { ...prev, devices: currentDevices };` |
| `src/hooks/useWebMidi.ts:148` | Inspect; preserve unrelated MIDI/audio/device behavior | `const getDevicesFromWebMidi = (): MidiDevice[] => {` |
| `src/hooks/useWebMidi.ts:210` | Inspect; preserve unrelated MIDI/audio/device behavior | `devices: getDevicesFromWebMidi(),` |
| `src/hooks/useWebMidi.ts:226` | Inspect; preserve unrelated MIDI/audio/device behavior | `devices: getDevicesFromWebMidi(),` |
| `src/hooks/useWebMidi.ts:339` | Inspect; preserve unrelated MIDI/audio/device behavior | `const refreshDevices = useCallback(() => {` |
| `src/hooks/useWebMidi.ts:341` | Inspect; preserve unrelated MIDI/audio/device behavior | `const devices = getDevicesFromWebMidi();` |
| `src/hooks/useWebMidi.ts:349` | Inspect; preserve unrelated MIDI/audio/device behavior | `refreshDevices,` |
| `src/midi/ccProfile.ts:1` | Delete with removed subject | `import { NINA_PROFILE, type NinaDesiredValues } from './ninaProfile';` |
| `src/midi/ccProfile.ts:3` | Delete with removed subject | `export const CUSTOM_CC_PROFILE_ID = 'custom-cc' as const;` |
| `src/midi/ccProfile.ts:4` | Delete with removed subject | `export type CcProfileId = typeof CUSTOM_CC_PROFILE_ID &#124; typeof NINA_PROFILE.id;` |
| `src/midi/ccProfile.ts:6` | Delete with removed subject | `export type CcSlot = {` |
| `src/midi/ccProfile.ts:17` | Delete with removed subject | `export const createCcSlots = (profile: CcProfileId): CcSlot[] => {` |
| `src/midi/ccProfile.ts:18` | Delete with removed subject | `const slots: CcSlot[] = Array.from({ length: 8 }, (_, index) => ({` |
| `src/midi/ccProfile.ts:25` | Delete with removed subject | `if (profile === NINA_PROFILE.id) {` |
| `src/midi/ccProfile.ts:26` | Delete with removed subject | `const controls = Object.values(NINA_PROFILE.parameters);` |
| `src/midi/ccProfile.ts:40` | Delete with removed subject | `export const slotsFromLegacyNina = (desired: NinaDesiredValues): CcSlot[] => {` |
| `src/midi/ccProfile.ts:41` | Delete with removed subject | `const slots = createCcSlots(NINA_PROFILE.id);` |
| `src/midi/ccProfile.ts:49` | Delete with removed subject | `export const validateCcSlots = (value: unknown): CcSlot[] => {` |
| `src/midi/ccProfile.ts:91` | Delete with removed subject | `export const buildCcMessage = (slot: CcSlot, channel: number) => {` |
| `src/midi/deviceSetup.ts:2` | Delete with removed subject | `NINA_PROFILE,` |
| `src/midi/deviceSetup.ts:3` | Delete with removed subject | `validateNinaValues,` |
| `src/midi/deviceSetup.ts:4` | Delete with removed subject | `type NinaDesiredValues,` |
| `src/midi/deviceSetup.ts:5` | Delete with removed subject | `type NinaParameterId,` |
| `src/midi/deviceSetup.ts:7` | Delete with removed subject | `import { CUSTOM_CC_PROFILE_ID, validateCcSlots, type CcProfileId, type CcSlot } from './ccProfile';` |
| `src/midi/deviceSetup.ts:9` | Delete with removed subject | `export const DEVICE_SETUP_STORAGE_KEY = 'op-patchstudio.devices.setups.v1';` |
| `src/midi/deviceSetup.ts:11` | Delete with removed subject | `export type DeviceSetup = {` |
| `src/midi/deviceSetup.ts:13` | Delete with removed subject | `profileId: typeof NINA_PROFILE.id;` |
| `src/midi/deviceSetup.ts:19` | Delete with removed subject | `desired: NinaDesiredValues;` |
| `src/midi/deviceSetup.ts:24` | Delete with removed subject | `export type CustomDeviceSetup = {` |
| `src/midi/deviceSetup.ts:26` | Delete with removed subject | `profileId: CcProfileId;` |
| `src/midi/deviceSetup.ts:30` | Delete with removed subject | `outputHint?: DeviceSetup['outputHint'];` |
| `src/midi/deviceSetup.ts:32` | Delete with removed subject | `slots: CcSlot[];` |
| `src/midi/deviceSetup.ts:37` | Delete with removed subject | `export type StoredDeviceSetup = DeviceSetup &#124; CustomDeviceSetup;` |
| `src/midi/deviceSetup.ts:69` | Delete with removed subject | `const DESIRED_KEYS = Object.keys(NINA_PROFILE.parameters) as NinaParameterId[];` |
| `src/midi/deviceSetup.ts:157` | Delete with removed subject | `const readOutputHint = (value: unknown): DeviceSetup['outputHint'] => {` |
| `src/midi/deviceSetup.ts:161` | Delete with removed subject | `const outputHint: NonNullable<DeviceSetup['outputHint']> = {};` |
| `src/midi/deviceSetup.ts:176` | Delete with removed subject | `const readDesiredValues = (value: unknown): NinaDesiredValues => {` |
| `src/midi/deviceSetup.ts:186` | Delete with removed subject | `const desired: NinaDesiredValues = {` |
| `src/midi/deviceSetup.ts:192` | Delete with removed subject | `const result = validateNinaValues(desired);` |
| `src/midi/deviceSetup.ts:202` | Delete with removed subject | `const validateLegacyDeviceSetup = (value: unknown): DeviceSetup => {` |
| `src/midi/deviceSetup.ts:207` | Delete with removed subject | `if (value.profileId !== NINA_PROFILE.id) throw new Error('Unsupported device setup profileId.');` |
| `src/midi/deviceSetup.ts:208` | Delete with removed subject | `if (value.profileVersion !== NINA_PROFILE.version)` |
| `src/midi/deviceSetup.ts:218` | Delete with removed subject | `const setup: DeviceSetup = {` |
| `src/midi/deviceSetup.ts:220` | Delete with removed subject | `profileId: NINA_PROFILE.id,` |
| `src/midi/deviceSetup.ts:221` | Delete with removed subject | `profileVersion: NINA_PROFILE.version,` |
| `src/midi/deviceSetup.ts:233` | Delete with removed subject | `const validateV2DeviceSetup = (value: JsonRecord): CustomDeviceSetup => {` |
| `src/midi/deviceSetup.ts:236` | Delete with removed subject | `if (value.profileId !== CUSTOM_CC_PROFILE_ID && value.profileId !== NINA_PROFILE.id) {` |
| `src/midi/deviceSetup.ts:246` | Delete with removed subject | `const setup: CustomDeviceSetup = {` |
| `src/midi/deviceSetup.ts:253` | Delete with removed subject | `slots: validateCcSlots(value.slots),` |
| `src/midi/deviceSetup.ts:261` | Delete with removed subject | `const validateDeviceSetup = (value: unknown): StoredDeviceSetup => {` |
| `src/midi/deviceSetup.ts:264` | Delete with removed subject | `? validateV2DeviceSetup(value)` |
| `src/midi/deviceSetup.ts:265` | Delete with removed subject | `: validateLegacyDeviceSetup(value);` |
| `src/midi/deviceSetup.ts:268` | Delete with removed subject | `export const parseDeviceSetup = (json: string): StoredDeviceSetup => {` |
| `src/midi/deviceSetup.ts:270` | Delete with removed subject | `return validateDeviceSetup(JSON.parse(json) as unknown);` |
| `src/midi/deviceSetup.ts:273` | Delete with removed subject | `export const serializeDeviceSetup = (setup: StoredDeviceSetup): string =>` |
| `src/midi/deviceSetup.ts:274` | Delete with removed subject | `JSON.stringify(validateDeviceSetup(setup));` |
| `src/midi/deviceSetup.ts:276` | Delete with removed subject | `export class DeviceSetupStore {` |
| `src/midi/deviceSetup.ts:283` | Delete with removed subject | `load(): StoredDeviceSetup[] {` |
| `src/midi/deviceSetup.ts:284` | Delete with removed subject | `const stored = this.storage.getItem(DEVICE_SETUP_STORAGE_KEY);` |
| `src/midi/deviceSetup.ts:289` | Delete with removed subject | `return parsed.map((setup) => validateDeviceSetup(setup));` |
| `src/midi/deviceSetup.ts:292` | Delete with removed subject | `save(setups: readonly StoredDeviceSetup[]): void {` |
| `src/midi/deviceSetup.ts:294` | Delete with removed subject | `const validated: StoredDeviceSetup[] = [];` |
| `src/midi/deviceSetup.ts:299` | Delete with removed subject | `validated.push(validateDeviceSetup(setups[index]));` |
| `src/midi/deviceSetup.ts:301` | Delete with removed subject | `this.storage.setItem(DEVICE_SETUP_STORAGE_KEY, JSON.stringify(validated));` |
| `src/midi/ninaProfile.ts:1` | Delete with removed subject | `/** The documented, computer-side MIDI controls exposed by Melbourne Instruments NINA. */` |
| `src/midi/ninaProfile.ts:2` | Delete with removed subject | `export const NINA_PROFILE = {` |
| `src/midi/ninaProfile.ts:5` | Delete with removed subject | `label: 'Melbourne Instruments NINA',` |
| `src/midi/ninaProfile.ts:13` | Delete with removed subject | `sourceReferences: ['NINA MIDI implementation documentation'],` |
| `src/midi/ninaProfile.ts:18` | Delete with removed subject | `export type NinaParameterId = keyof typeof NINA_PROFILE.parameters;` |
| `src/midi/ninaProfile.ts:19` | Delete with removed subject | `export type NinaDesiredValues = { [Parameter in NinaParameterId]: number };` |
| `src/midi/ninaProfile.ts:21` | Delete with removed subject | `export type NinaValuesValidation =` |
| `src/midi/ninaProfile.ts:22` | Delete with removed subject | `&#124; { readonly ok: true; readonly values: NinaDesiredValues }` |
| `src/midi/ninaProfile.ts:23` | Delete with removed subject | `&#124; { readonly ok: false; readonly errors: Partial<Record<NinaParameterId, string>> };` |
| `src/midi/ninaProfile.ts:25` | Delete with removed subject | `const isParameterId = (parameter: string): parameter is NinaParameterId =>` |
| `src/midi/ninaProfile.ts:26` | Delete with removed subject | `Object.prototype.hasOwnProperty.call(NINA_PROFILE.parameters, parameter);` |
| `src/midi/ninaProfile.ts:31` | Delete with removed subject | `export const validateNinaValues = (values: NinaDesiredValues): NinaValuesValidation => {` |
| `src/midi/ninaProfile.ts:32` | Delete with removed subject | `const errors: Partial<Record<NinaParameterId, string>> = {};` |
| `src/midi/ninaProfile.ts:34` | Delete with removed subject | `for (const parameter of Object.keys(NINA_PROFILE.parameters) as NinaParameterId[]) {` |
| `src/midi/ninaProfile.ts:36` | Delete with removed subject | `const metadata = NINA_PROFILE.parameters[parameter];` |
| `src/midi/ninaProfile.ts:46` | Delete with removed subject | `export const buildNinaCc = (` |
| `src/midi/ninaProfile.ts:47` | Delete with removed subject | `parameter: NinaParameterId,` |
| `src/midi/ninaProfile.ts:51` | Delete with removed subject | `if (!isParameterId(parameter)) throw new Error(&#96;Unknown parameter for NINA: ${parameter}.&#96;);` |
| `src/midi/ninaProfile.ts:56` | Delete with removed subject | `const metadata = NINA_PROFILE.parameters[parameter];` |
| `src/styles/studio-opxy.css:100` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"][data-studio-theme="light"] .studio-devices-workspace .studio-setup-panel,` |
| `src/styles/studio-opxy.css:133` | Remove Devices/gear selector only | `/* Devices CC grid: ruled cells without painting the unused trailing cell as a solid gray block. */` |
| `src/styles/studio-opxy.css:180` | Remove Devices/gear selector only | `/* External gear: a black chassis strip in both schemes. */` |
| `src/styles/studio-opxy.css:181` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"] .studio-launch-gear,` |
| `src/styles/studio-opxy.css:182` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"][data-studio-theme="dark"] .studio-launch-gear { border-color: #000; background: var(--opxy-chassis); color: var(--opxy-screen-ink); }` |
| `src/styles/studio-opxy.css:183` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"] .studio-launch-gear:hover,` |
| `src/styles/studio-opxy.css:184` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"][data-studio-theme="dark"] .studio-launch-gear:hover { background: #1b1b1b; }` |
| `src/styles/studio-opxy.css:185` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"] .studio-launch-gear-title small,` |
| `src/styles/studio-opxy.css:186` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"] .studio-launch-gear-flow i { color: var(--opxy-screen-mid); }` |
| `src/styles/studio-opxy.css:187` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"] .studio-launch-gear-flow { border-color: #4a4a4a; background: var(--opxy-screen); }` |
| `src/styles/studio-opxy.css:188` | Remove Devices/gear selector only | `:root[data-studio-appearance="opxy"] .studio-launch-gear-flow span { border-color: var(--opxy-screen-mid); }` |
| `src/styles/studio.css:385` | Remove Devices/gear selector only | `/* Unified launch surface: one row of task modules, the External gear strip, then secondary shortcuts. */` |
| `src/styles/studio.css:429` | Remove Devices/gear selector only | `.studio-launch-gear { display: grid; grid-template-columns: minmax(160px, 15rem) minmax(0, 1fr) auto; align-items: center; gap: 1.25rem; width: 100%; min-height: 96px; padding: 1rem 1.25rem; border: 1px solid #101112; border-radius: 0; background: #151615; color: #f3f4ed; text-align: left; cursor: pointer; }` |
| `src/styles/studio.css:430` | Remove Devices/gear selector only | `.studio-launch-gear:hover { background: #20211f; }` |
| `src/styles/studio.css:431` | Remove Devices/gear selector only | `.studio-launch-gear-title { display: grid; gap: .3rem; }` |
| `src/styles/studio.css:432` | Remove Devices/gear selector only | `.studio-launch-gear-title strong { font-size: 1rem; font-weight: 500; text-transform: uppercase; }` |
| `src/styles/studio.css:433` | Remove Devices/gear selector only | `.studio-launch-gear-title small { color: #c9cbc4; font-family: var(--studio-launch-mono); font-size: .7rem; letter-spacing: .08em; text-transform: uppercase; }` |
| `src/styles/studio.css:434` | Remove Devices/gear selector only | `.studio-launch-gear-flow { display: flex; align-items: center; justify-content: space-around; gap: .75rem; min-width: 0; min-height: 62px; padding: .5rem 1rem; border: 1px dashed #85867f; }` |
| `src/styles/studio.css:435` | Remove Devices/gear selector only | `.studio-launch-gear-flow span { padding: .45rem .7rem; border: 1px solid #c9cbc4; font-family: var(--studio-launch-mono); font-size: .72rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; }` |
| `src/styles/studio.css:436` | Remove Devices/gear selector only | `.studio-launch-gear-flow i { color: #c9cbc4; font-style: normal; }` |
| `src/styles/studio.css:437` | Remove Devices/gear selector only | `.studio-launch-gear-cta { font-family: var(--studio-launch-mono); font-size: .72rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; }` |
| `src/styles/studio.css:444` | Remove Devices/gear selector only | `:root[data-studio-theme="dark"] .studio-launch-gear { border-color: var(--studio-system-rule); background: #0d0e0d; }` |
| `src/styles/studio.css:445` | Remove Devices/gear selector only | `:root[data-studio-theme="dark"] .studio-launch-gear:hover { background: #151615; }` |
| `src/styles/studio.css:449` | Remove Devices/gear selector only | `.studio-launch-gear { grid-template-columns: minmax(0, 1fr) auto; }` |
| `src/styles/studio.css:450` | Remove Devices/gear selector only | `.studio-launch-gear-flow { grid-column: 1 / -1; grid-row: 2; }` |
| `src/styles/studio.css:458` | Remove Devices/gear selector only | `.studio-launch-gear-flow { justify-content: space-between; gap: .35rem; padding: .45rem; }` |
| `src/styles/studio.css:459` | Remove Devices/gear selector only | `.studio-launch-gear-flow span { padding: .35rem .4rem; font-size: .64rem; }` |
| `src/styles/studio.css:613` | Remove Devices/gear selector only | `.studio-devices-workspace { display: grid; gap: 1rem; }` |
| `src/styles/studio.css:614` | Remove Devices/gear selector only | `.studio-devices-workspace > .studio-setup-panel { min-width: 0; }` |
| `src/styles/studio.css:615` | Remove Devices/gear selector only | `.studio-devices-workspace .studio-setup-panel > p { max-width: 72ch; color: var(--studio-system-muted); line-height: 1.45; }` |
| `src/styles/studio.css:887` | Remove Devices/gear selector only | `.studio-launch-gear-flow { flex-wrap: wrap; }` |
| `src/styles/studio.css:888` | Remove Devices/gear selector only | `.studio-launch-gear-cta { white-space: normal; }` |
| `src/styles/studio.css:893` | Remove Devices/gear selector only | `.studio-launch-gear { grid-template-columns: minmax(0, 1fr); }` |
| `src/styles/studio.css:894` | Remove Devices/gear selector only | `.studio-launch-gear-flow { grid-column: auto; grid-row: auto; }` |
| `src/test/audio/recording/captureSession.test.ts:69` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:71` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:72` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:109` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:111` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:112` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:136` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:138` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:139` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:155` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:157` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:158` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:175` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:179` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:180` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:197` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:199` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:200` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:223` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:225` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:226` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:248` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:250` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:251` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:275` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:277` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:278` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:304` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:306` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:307` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:350` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:352` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:353` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:387` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: { getUserMedia, enumerateDevices: async () => [] } as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:425` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:427` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:428` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:479` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:481` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:482` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:502` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:504` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:505` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:532` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:534` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:535` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:570` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:572` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:573` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:594` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:596` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:597` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:635` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:637` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:638` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:662` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:664` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:665` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:704` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:706` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:707` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:744` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:746` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:747` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:784` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:786` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:787` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:820` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:822` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:823` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:860` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:862` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:863` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:903` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:905` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:906` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:939` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:941` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:942` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/audio/recording/captureSession.test.ts:958` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `mediaDevices: {` |
| `src/test/audio/recording/captureSession.test.ts:960` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [],` |
| `src/test/audio/recording/captureSession.test.ts:961` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `} as unknown as MediaDevices,` |
| `src/test/components/AutoSamplingPanel.test.tsx:174` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `/MIDI output is busy with Devices or track capture/i,` |
| `src/test/components/AutoSamplingPanel.test.tsx:512` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `audioDevices={[` |
| `src/test/components/AutoSamplingPanel.test.tsx:702` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `audioDevices={[{ deviceId: 'input-a', label: 'Input A' }]}` |
| `src/test/components/AutoSamplingPanel.test.tsx:759` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `audioDevices={[{ deviceId: 'input-a', label: 'Input A' }]}` |
| `src/test/components/AutoSamplingPanel.test.tsx:805` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `audioDevices={[{ deviceId: 'input-a', label: 'Input A' }]}` |
| `src/test/components/DevicesWorkspace.test.tsx:4` | Delete with removed subject | `import { DevicesWorkspace } from '../../components/devices/DevicesWorkspace';` |
| `src/test/components/DevicesWorkspace.test.tsx:14` | Delete with removed subject | `import { DeviceSetupStore, type DeviceSetup } from '../../midi/deviceSetup';` |
| `src/test/components/DevicesWorkspace.test.tsx:15` | Delete with removed subject | `import { NINA_PROFILE } from '../../midi/ninaProfile';` |
| `src/test/components/DevicesWorkspace.test.tsx:20` | Delete with removed subject | `name: 'NINA USB',` |
| `src/test/components/DevicesWorkspace.test.tsx:26` | Delete with removed subject | `name: 'NINA USB Input',` |
| `src/test/components/DevicesWorkspace.test.tsx:31` | Delete with removed subject | `const savedSetup = (overrides: Partial<DeviceSetup> = {}): DeviceSetup => ({` |
| `src/test/components/DevicesWorkspace.test.tsx:33` | Delete with removed subject | `profileId: NINA_PROFILE.id,` |
| `src/test/components/DevicesWorkspace.test.tsx:36` | Delete with removed subject | `name: 'Studio NINA',` |
| `src/test/components/DevicesWorkspace.test.tsx:156` | Delete with removed subject | `function memoryStore(seed: DeviceSetup[] = []) {` |
| `src/test/components/DevicesWorkspace.test.tsx:160` | Delete with removed subject | `save: vi.fn((next: readonly DeviceSetup[]) => {` |
| `src/test/components/DevicesWorkspace.test.tsx:256` | Delete with removed subject | `describe('DevicesWorkspace', () => {` |
| `src/test/components/DevicesWorkspace.test.tsx:266` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:292` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:311` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:313` | Delete with removed subject | `expect(screen.getByRole('heading', { name: 'Devices' })).toBeInTheDocument();` |
| `src/test/components/DevicesWorkspace.test.tsx:318` | Delete with removed subject | `await user.type(screen.getByLabelText('Setup name'), 'Desk NINA');` |
| `src/test/components/DevicesWorkspace.test.tsx:323` | Delete with removed subject | `[JSON.stringify(savedSetup({ id: 'imported', name: 'Imported NINA' }))],` |
| `src/test/components/DevicesWorkspace.test.tsx:337` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore([savedSetup()])} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:351` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:374` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:406` | Delete with removed subject | `render(<DevicesWorkspace session={fakeSession()} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:415` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:448` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore([savedSetup()])} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:477` | Delete with removed subject | `const second = { ...connectedOutput, id: 'nina-second', name: 'NINA USB 2' };` |
| `src/test/components/DevicesWorkspace.test.tsx:485` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:498` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported={false} />);` |
| `src/test/components/DevicesWorkspace.test.tsx:509` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:556` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:560` | Delete with removed subject | `'1970-01-01T00:00:00.001Z · Outgoing · NINA USB · Channel 2 · B1 1D 40 · Cutoff · sent',` |
| `src/test/components/DevicesWorkspace.test.tsx:565` | Delete with removed subject | `'1970-01-01T00:00:00.002Z · Incoming · NINA USB Input · B1 1C 5B · received',` |
| `src/test/components/DevicesWorkspace.test.tsx:570` | Delete with removed subject | `'1970-01-01T00:00:00.003Z · Outgoing · NINA USB · Channel 2 · B1 1E 30 · Drive · failed: Unable to send MIDI CC to the selected output.',` |
| `src/test/components/DevicesWorkspace.test.tsx:579` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore([savedSetup()])} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:591` | Delete with removed subject | `expect(screen.getByRole('option', { name: 'Studio NINA' })).toBeInTheDocument();` |
| `src/test/components/DevicesWorkspace.test.tsx:602` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:615` | Delete with removed subject | `'Studio NINA',` |
| `src/test/components/DevicesWorkspace.test.tsx:631` | Delete with removed subject | `render(<DevicesWorkspace session={fakeSession()} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:641` | Delete with removed subject | `'Studio NINA',` |
| `src/test/components/DevicesWorkspace.test.tsx:651` | Delete with removed subject | `const store = new DeviceSetupStore(storageDouble());` |
| `src/test/components/DevicesWorkspace.test.tsx:652` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:679` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:686` | Delete with removed subject | `expect(screen.getByText(/Autosampling owns NINA USB/)).toBeInTheDocument();` |
| `src/test/components/DevicesWorkspace.test.tsx:701` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:729` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:757` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:781` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore([savedSetup()])} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:801` | Delete with removed subject | `const outputA = realOutput('nina-a', 'NINA A');` |
| `src/test/components/DevicesWorkspace.test.tsx:802` | Delete with removed subject | `const outputB = realOutput('nina-b', 'NINA B');` |
| `src/test/components/DevicesWorkspace.test.tsx:808` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:813` | Delete with removed subject | `expect(screen.getByText('Destination: NINA A')).toBeInTheDocument();` |
| `src/test/components/DevicesWorkspace.test.tsx:826` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:832` | Delete with removed subject | `screen.getByText('Output: NINA USB · Channel: 1 · CC: 29 · Value: 64'),` |
| `src/test/components/DevicesWorkspace.test.tsx:840` | Delete with removed subject | `screen.getByText('Output: NINA USB · Channel: 1 · CC: 28 · Value: 91'),` |
| `src/test/components/DevicesWorkspace.test.tsx:868` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:922` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore([savedSetup()])} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:955` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:977` | Delete with removed subject | `const output = realOutput('same-id', 'NINA Original');` |
| `src/test/components/DevicesWorkspace.test.tsx:984` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:1008` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:1032` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:1050` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={store} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:1053` | Delete with removed subject | `await user.selectOptions(screen.getByLabelText('Device profile'), NINA_PROFILE.id);` |
| `src/test/components/DevicesWorkspace.test.tsx:1058` | Delete with removed subject | `await user.type(name, 'Renamed NINA');` |
| `src/test/components/DevicesWorkspace.test.tsx:1075` | Delete with removed subject | `render(<DevicesWorkspace session={session} store={memoryStore([savedSetup()])} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:1090` | Delete with removed subject | `const view = render(<DevicesWorkspace session={session} store={memoryStore()} supported />);` |
| `src/test/components/DevicesWorkspace.test.tsx:1111` | Delete with removed subject | `await user.click(screen.getByRole('button', { name: 'Devices' }));` |
| `src/test/components/DevicesWorkspace.test.tsx:1112` | Delete with removed subject | `expect(await screen.findByRole('heading', { name: 'Devices' })).toBeInTheDocument();` |
| `src/test/components/DrumKeyboard.test.tsx:26` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `refreshDevices: vi.fn(),` |
| `src/test/components/MidiDeviceSelector.test.tsx:16` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `refreshDevices: vi.fn(),` |
| `src/test/components/MidiDeviceSelector.test.tsx:41` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `expect(midi.refreshDevices).toHaveBeenCalledOnce();` |
| `src/test/components/MidiDeviceSelector.test.tsx:46` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `expect(midi.refreshDevices).toHaveBeenCalledTimes(2);` |
| `src/test/components/RecordingModal.test.tsx:499` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `Object.assign(navigator.mediaDevices, {` |
| `src/test/components/RecordingModal.test.tsx:501` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: vi.fn().mockResolvedValue([]),` |
| `src/test/components/RecordingModal.test.tsx:1336` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();` |
| `src/test/components/RecordingModal.test.tsx:1350` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `await waitFor(() => expect(navigator.mediaDevices.enumerateDevices).toHaveBeenCalled());` |
| `src/test/components/RecordingModal.test.tsx:1352` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `expect(navigator.mediaDevices.addEventListener).toHaveBeenCalledWith(` |
| `src/test/components/RecordingModal.test.tsx:1357` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `expect(navigator.mediaDevices.removeEventListener).toHaveBeenCalledWith(` |
| `src/test/components/StemRecordingModal.test.tsx:16` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `const originalEnumerate = navigator.mediaDevices.enumerateDevices;` |
| `src/test/components/StemRecordingModal.test.tsx:48` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `navigator.mediaDevices.enumerateDevices = originalEnumerate;` |
| `src/test/components/StemRecordingModal.test.tsx:51` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `const media = vi.spyOn(navigator.mediaDevices, 'getUserMedia'),` |
| `src/test/components/StemRecordingModal.test.tsx:134` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([` |
| `src/test/components/StemRecordingModal.test.tsx:186` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([` |
| `src/test/components/StemRecordingModal.test.tsx:207` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await screen.findByText(/MIDI output is busy with Devices or automatic sampling/i),` |
| `src/test/components/StemRecordingModal.test.tsx:225` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([` |
| `src/test/components/StemRecordingModal.test.tsx:266` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([` |
| `src/test/components/StemRecordingModal.test.tsx:310` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([` |
| `src/test/components/StemRecordingModal.test.tsx:390` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([` |
| `src/test/components/StudioShell.test.tsx:43` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `expect(screen.getByRole('button', { name: 'Devices' })).toBeInTheDocument();` |
| `src/test/components/StudioShell.test.tsx:59` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `it('renders one launch surface with four diagrammed modules, External gear and secondary shortcuts', () => {` |
| `src/test/components/StudioShell.test.tsx:113` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `within(launch).getByRole('button', { name: 'External gear Open devices' }),` |
| `src/test/components/StudioShell.test.tsx:168` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `it('routes External gear to Devices and the secondary shortcuts to Library and Transfer', () => {` |
| `src/test/components/StudioShell.test.tsx:170` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `fireEvent.click(screen.getByRole('button', { name: 'External gear Open devices' }));` |
| `src/test/components/StudioShell.test.tsx:171` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `expect(window.location.hash).toBe('#/studio/devices');` |
| `src/test/components/UXEditing.test.tsx:39` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `refreshDevices: vi.fn(),` |
| `src/test/components/UXRecording.test.tsx:326` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `Object.assign(navigator.mediaDevices, {` |
| `src/test/components/UXRecording.test.tsx:328` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: vi.fn().mockResolvedValue([]),` |
| `src/test/components/UXRecording.test.tsx:432` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `originalEnumerate = navigator.mediaDevices.enumerateDevices;` |
| `src/test/components/UXRecording.test.tsx:437` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `navigator.mediaDevices.enumerateDevices = originalEnumerate;` |
| `src/test/components/UXRecording.test.tsx:448` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([` |
| `src/test/components/VirtualMidiKeyboardShortcuts.test.tsx:11` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `refreshDevices: vi.fn(),` |
| `src/test/midi/ccProfile.test.ts:2` | Delete with removed subject | `import { buildCcMessage, createCcSlots, validateCcSlots } from '../../midi/ccProfile';` |
| `src/test/midi/ccProfile.test.ts:5` | Delete with removed subject | `it('starts custom setups empty and NINA as an editable four-control template', () => {` |
| `src/test/midi/ccProfile.test.ts:6` | Delete with removed subject | `const custom = createCcSlots('custom-cc');` |
| `src/test/midi/ccProfile.test.ts:7` | Delete with removed subject | `const nina = createCcSlots('melbourne-instruments-nina');` |
| `src/test/midi/ccProfile.test.ts:22` | Delete with removed subject | `const slots = createCcSlots('custom-cc');` |
| `src/test/midi/ccProfile.test.ts:24` | Delete with removed subject | `expect(validateCcSlots(slots)).toEqual(slots);` |
| `src/test/midi/ccProfile.test.ts:25` | Delete with removed subject | `expect(buildCcMessage(slots[0], 3)).toEqual({` |
| `src/test/midi/ccProfile.test.ts:32` | Delete with removed subject | `expect(() => validateCcSlots(slots)).toThrow(/duplicate/i);` |
| `src/test/midi/ccProfile.test.ts:33` | Delete with removed subject | `expect(() => buildCcMessage(slots[2], 3)).toThrow(/disabled/i);` |
| `src/test/midi/deviceSetup.test.ts:3` | Delete with removed subject | `DEVICE_SETUP_STORAGE_KEY,` |
| `src/test/midi/deviceSetup.test.ts:4` | Delete with removed subject | `DeviceSetupStore,` |
| `src/test/midi/deviceSetup.test.ts:5` | Delete with removed subject | `parseDeviceSetup,` |
| `src/test/midi/deviceSetup.test.ts:6` | Delete with removed subject | `serializeDeviceSetup,` |
| `src/test/midi/deviceSetup.test.ts:7` | Delete with removed subject | `type CustomDeviceSetup,` |
| `src/test/midi/deviceSetup.test.ts:8` | Delete with removed subject | `type DeviceSetup,` |
| `src/test/midi/deviceSetup.test.ts:10` | Delete with removed subject | `import { createCcSlots } from '../../midi/ccProfile';` |
| `src/test/midi/deviceSetup.test.ts:12` | Delete with removed subject | `const validNinaSetup: DeviceSetup = {` |
| `src/test/midi/deviceSetup.test.ts:17` | Delete with removed subject | `name: 'Studio NINA',` |
| `src/test/midi/deviceSetup.test.ts:18` | Delete with removed subject | `outputHint: { id: 'old-id', name: 'NINA MIDI' },` |
| `src/test/midi/deviceSetup.test.ts:32` | Delete with removed subject | `const memoryStorageWith = (setups?: readonly DeviceSetup[]) => {` |
| `src/test/midi/deviceSetup.test.ts:34` | Delete with removed subject | `if (setups) values.set(DEVICE_SETUP_STORAGE_KEY, JSON.stringify(setups));` |
| `src/test/midi/deviceSetup.test.ts:47` | Delete with removed subject | `it('round-trips a v2 generic eight-slot setup while preserving v1 NINA imports', () => {` |
| `src/test/midi/deviceSetup.test.ts:48` | Delete with removed subject | `const slots = createCcSlots('custom-cc');` |
| `src/test/midi/deviceSetup.test.ts:50` | Delete with removed subject | `const generic: CustomDeviceSetup = {` |
| `src/test/midi/deviceSetup.test.ts:61` | Delete with removed subject | `expect(parseDeviceSetup(serializeDeviceSetup(generic))).toEqual(generic);` |
| `src/test/midi/deviceSetup.test.ts:62` | Delete with removed subject | `expect(parseDeviceSetup(JSON.stringify(validNinaSetup))).toEqual(validNinaSetup);` |
| `src/test/midi/deviceSetup.test.ts:64` | Delete with removed subject | `parseDeviceSetup(JSON.stringify({ ...generic, slots: slots.slice(0, 7) })),` |
| `src/test/midi/deviceSetup.test.ts:67` | Delete with removed subject | `it('accepts only the exact v1 NINA computer-side setup shape', () => {` |
| `src/test/midi/deviceSetup.test.ts:68` | Delete with removed subject | `const setup = parseDeviceSetup(JSON.stringify(validNinaSetup));` |
| `src/test/midi/deviceSetup.test.ts:71` | Delete with removed subject | `expect(setup.outputHint).toEqual({ id: 'old-id', name: 'NINA MIDI' });` |
| `src/test/midi/deviceSetup.test.ts:72` | Delete with removed subject | `if (setup.schemaVersion !== 1) throw new Error('Expected a legacy NINA setup.');` |
| `src/test/midi/deviceSetup.test.ts:88` | Delete with removed subject | `} satisfies DeviceSetup;` |
| `src/test/midi/deviceSetup.test.ts:90` | Delete with removed subject | `const first = serializeDeviceSetup(reordered);` |
| `src/test/midi/deviceSetup.test.ts:91` | Delete with removed subject | `const second = serializeDeviceSetup(parseDeviceSetup(first));` |
| `src/test/midi/deviceSetup.test.ts:94` | Delete with removed subject | `expect(parseDeviceSetup(second)).toEqual(validNinaSetup);` |
| `src/test/midi/deviceSetup.test.ts:160` | Delete with removed subject | `expect(() => parseDeviceSetup(json)).toThrow();` |
| `src/test/midi/deviceSetup.test.ts:167` | Delete with removed subject | `} as DeviceSetup;` |
| `src/test/midi/deviceSetup.test.ts:169` | Delete with removed subject | `expect(() => serializeDeviceSetup(invalid)).toThrow(/cutoff/i);` |
| `src/test/midi/deviceSetup.test.ts:176` | Delete with removed subject | `const store = new DeviceSetupStore(storage);` |
| `src/test/midi/deviceSetup.test.ts:192` | Delete with removed subject | `const store = new DeviceSetupStore(storage);` |
| `src/test/midi/deviceSetup.test.ts:193` | Delete with removed subject | `const invalid = { ...validNinaSetup, channel: 0 } as DeviceSetup;` |
| `src/test/midi/deviceSetup.test.ts:202` | Delete with removed subject | `const store = new DeviceSetupStore(storage);` |
| `src/test/midi/deviceSetup.test.ts:203` | Delete with removed subject | `const storedBeforeSave = values.get(DEVICE_SETUP_STORAGE_KEY);` |
| `src/test/midi/deviceSetup.test.ts:205` | Delete with removed subject | `expect(() => store.save(new Array(1) as DeviceSetup[])).toThrow(/setup/i);` |
| `src/test/midi/deviceSetup.test.ts:207` | Delete with removed subject | `expect(values.get(DEVICE_SETUP_STORAGE_KEY)).toBe(storedBeforeSave);` |
| `src/test/midi/deviceSetup.test.ts:213` | Delete with removed subject | `const store = new DeviceSetupStore(storage);` |
| `src/test/midi/deviceSetup.test.ts:214` | Delete with removed subject | `let activeSetup: ReturnType<typeof parseDeviceSetup> = validNinaSetup;` |
| `src/test/midi/deviceSetup.test.ts:222` | Delete with removed subject | `const parsed = parseDeviceSetup(json);` |
| `src/test/midi/deviceSetup.test.ts:236` | Delete with removed subject | `DEVICE_SETUP_STORAGE_KEY,` |
| `src/test/midi/deviceSetup.test.ts:243` | Delete with removed subject | `expect(() => new DeviceSetupStore(storage).load()).toThrow(/desired/i);` |
| `src/test/midi/deviceSetup.test.ts:263` | Delete with removed subject | `expect(() => new DeviceSetupStore(readFailure).load()).toThrow(readError);` |
| `src/test/midi/deviceSetup.test.ts:264` | Delete with removed subject | `expect(() => new DeviceSetupStore(writeFailure).save([validNinaSetup])).toThrow(writeError);` |
| `src/test/midi/ninaProfile.test.ts:3` | Delete with removed subject | `buildNinaCc,` |
| `src/test/midi/ninaProfile.test.ts:4` | Delete with removed subject | `NINA_PROFILE,` |
| `src/test/midi/ninaProfile.test.ts:5` | Delete with removed subject | `validateNinaValues,` |
| `src/test/midi/ninaProfile.test.ts:6` | Delete with removed subject | `type NinaDesiredValues,` |
| `src/test/midi/ninaProfile.test.ts:9` | Delete with removed subject | `describe('NINA profile', () => {` |
| `src/test/midi/ninaProfile.test.ts:15` | Delete with removed subject | `] as const)('encodes documented NINA %s CC', (id, controller) => {` |
| `src/test/midi/ninaProfile.test.ts:16` | Delete with removed subject | `expect(buildNinaCc(id, 16, 127)).toEqual({` |
| `src/test/midi/ninaProfile.test.ts:20` | Delete with removed subject | `label: NINA_PROFILE.parameters[id].label,` |
| `src/test/midi/ninaProfile.test.ts:25` | Delete with removed subject | `expect(() => buildNinaCc('cutoff', 0, 64)).toThrow(/1 to 16/);` |
| `src/test/midi/ninaProfile.test.ts:26` | Delete with removed subject | `expect(() => buildNinaCc('cutoff', 1, 128)).toThrow(/0 to 127/);` |
| `src/test/midi/ninaProfile.test.ts:27` | Delete with removed subject | `expect(() => buildNinaCc('cutoff', 1, 64.5)).toThrow(/whole numbers/);` |
| `src/test/midi/ninaProfile.test.ts:28` | Delete with removed subject | `expect(() => buildNinaCc('unknown' as never, 1, 64)).toThrow(/unknown parameter/i);` |
| `src/test/midi/ninaProfile.test.ts:32` | Delete with removed subject | `const values: NinaDesiredValues = {` |
| `src/test/midi/ninaProfile.test.ts:38` | Delete with removed subject | `expect(validateNinaValues(values)).toEqual({ ok: true, values });` |
| `src/test/midi/ninaProfile.test.ts:39` | Delete with removed subject | `expect(validateNinaValues({ ...values, cutoff: 128 })).toEqual({` |
| `src/test/midi/ninaProfile.test.ts:46` | Delete with removed subject | `expect(NINA_PROFILE.id).toBe('melbourne-instruments-nina');` |
| `src/test/midi/ninaProfile.test.ts:47` | Delete with removed subject | `expect(NINA_PROFILE.version).toBe(1);` |
| `src/test/midi/ninaProfile.test.ts:48` | Delete with removed subject | `expect(Object.keys(NINA_PROFILE.parameters)).toEqual([` |
| `src/test/midi/ninaProfile.test.ts:54` | Delete with removed subject | `expect(NINA_PROFILE.parameters.cutoff.safeTestValue).toBe(64);` |
| `src/test/setup.ts:191` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `// Mock navigator.mediaDevices` |
| `src/test/setup.ts:192` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `Object.defineProperty(navigator, 'mediaDevices', {` |
| `tests/e2e/auto-sampling.spec.ts:82` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `const devices = await page.evaluate(async () => navigator.mediaDevices.enumerateDevices()),` |
| `tests/e2e/devices-workspace.spec.ts:3` | Delete with removed subject | `type DevicesMidiEvidence = {` |
| `tests/e2e/devices-workspace.spec.ts:10` | Delete with removed subject | `__devicesMidiEvidence: () => DevicesMidiEvidence;` |
| `tests/e2e/devices-workspace.spec.ts:16` | Delete with removed subject | `test('Devices keeps setup actions silent, honors route locks, and rejects a stale selected output', async ({` |
| `tests/e2e/devices-workspace.spec.ts:54` | Delete with removed subject | `const primary = new FakeMidiOutput('nina-primary', 'NINA Test A');` |
| `tests/e2e/devices-workspace.spec.ts:55` | Delete with removed subject | `const secondary = new FakeMidiOutput('nina-secondary', 'NINA Test B');` |
| `tests/e2e/devices-workspace.spec.ts:101` | Delete with removed subject | `await page.getByRole('button', { name: 'Devices', exact: true }).click();` |
| `tests/e2e/devices-workspace.spec.ts:102` | Delete with removed subject | `await expect(page.getByRole('heading', { name: 'Devices', exact: true })).toBeVisible();` |
| `tests/e2e/devices-workspace.spec.ts:212` | Delete with removed subject | `await expect(page.getByText(/Autosampling owns NINA Test A/)).toBeVisible();` |
| `tests/e2e/devices-workspace.spec.ts:237` | Delete with removed subject | `'Outgoing · NINA Test A · Channel 16 · BF 1D 40 · Cutoff · sent',` |
| `tests/e2e/exhaustive-surfaces.spec.ts:87` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `if (navigator.mediaDevices)` |
| `tests/e2e/exhaustive-surfaces.spec.ts:88` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {` |
| `tests/e2e/exhaustive-surfaces.spec.ts:288` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `const workspaceNav = (page: Page, name: 'Overview' &#124; 'Library' &#124; 'Transfer' &#124; 'Devices') =>` |
| `tests/e2e/exhaustive-surfaces.spec.ts:447` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await workspaceNav(page, 'Devices').click();` |
| `tests/e2e/exhaustive-surfaces.spec.ts:448` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(page.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();` |
| `tests/e2e/exhaustive-surfaces.spec.ts:912` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await workspaceNav(page, 'Devices').click();` |
| `tests/e2e/exhaustive-surfaces.spec.ts:913` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(page.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();` |
| `tests/e2e/exhaustive-surfaces.spec.ts:952` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `const positions = ['Help', 'Devices', 'Transfer', 'Library', 'Overview'].map((name) =>` |
| `tests/e2e/final-coverage-gaps.spec.ts:43` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `if (navigator.mediaDevices)` |
| `tests/e2e/final-coverage-gaps.spec.ts:44` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {` |
| `tests/e2e/final-coverage-gaps.spec.ts:302` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `test('Devices: Edit CC mapping opens the slot editor, edits update the enabled count, and collapsing keeps them', async ({` |
| `tests/e2e/final-coverage-gaps.spec.ts:306` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await page.goto('/#/studio/devices');` |
| `tests/e2e/final-coverage-gaps.spec.ts:307` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(page.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();` |
| `tests/e2e/guided-missing-notes.spec.ts:103` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `const devices = await page.evaluate(() => navigator.mediaDevices.enumerateDevices());` |
| `tests/e2e/guided-multisample-flow.spec.ts:77` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `const devices = await page.evaluate(() => navigator.mediaDevices.enumerateDevices());` |
| `tests/e2e/recording-fake-device.spec.ts:17` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `const devices = await navigator.mediaDevices.enumerateDevices();` |
| `tests/e2e/recording-fake-device.spec.ts:19` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `const stream = await navigator.mediaDevices.getUserMedia({ audio: true });` |
| `tests/e2e/recording.spec.ts:24` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `getUserMedia: MediaDevices['getUserMedia'];` |
| `tests/e2e/recording.spec.ts:80` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `navigator.mediaDevices.getUserMedia === window.__opRecordingSynthetic.getUserMedia,` |
| `tests/e2e/recording.spec.ts:93` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `const getUserMedia: MediaDevices['getUserMedia'] = async (constraints) => {` |
| `tests/e2e/recording.spec.ts:133` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `enumerateDevices: async () => [` |
| `tests/e2e/recording.spec.ts:148` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: facade });` |
| `tests/e2e/recording.spec.ts:155` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `navigator.mediaDevices === facade && navigator.mediaDevices.getUserMedia === getUserMedia,` |
| `tests/e2e/recording.spec.ts:179` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `throw new Error('Synthetic MediaDevices facade installation failed closed');` |
| `tests/e2e/recordingFakeDeviceSetup.ts:4` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `export default async function recordingFakeDeviceSetup() {` |
| `tests/e2e/remaining-surfaces.spec.ts:74` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `if (navigator.mediaDevices)` |
| `tests/e2e/remaining-surfaces.spec.ts:75` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {` |
| `tests/e2e/stem-recording-device.spec.ts:20` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `const originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);` |
| `tests/e2e/stem-recording-device.spec.ts:21` | Retain unchanged: general audio/MIDI input, recording, shared infrastructure or unrelated test | `navigator.mediaDevices.getUserMedia = async (constraints) => {` |
| `tests/e2e/studio-appearance.spec.ts:170` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `const luminance = await page.locator('.studio-launch-gear').evaluate((element) => {` |
| `tests/e2e/studio-appearance.spec.ts:379` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `.getByRole('button', { name: 'Devices', exact: true })` |
| `tests/e2e/studio-design-contract.spec.ts:89` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(primary).toHaveText(['Overview', 'Library', 'Transfer', 'Devices']);` |
| `tests/e2e/studio-design-contract.spec.ts:150` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `const gear = launch.getByRole('button', { name: 'External gear Open devices' });` |
| `tests/e2e/studio-design-contract.spec.ts:165` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `expect(gearLuminance, 'External gear is a dark strip').toBeLessThan(0.15);` |
| `tests/e2e/studio-design-contract.spec.ts:200` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `'External gear Open devices',` |
| `tests/e2e/studio-design-contract.spec.ts:274` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await launch.getByRole('button', { name: 'External gear Open devices' }).click();` |
| `tests/e2e/studio-design-contract.spec.ts:276` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(page.getByRole('heading', { name: 'Devices', exact: true })).toBeVisible();` |
| `tests/e2e/studio-light-appearance.spec.ts:413` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await page.goto('/#/studio/devices', { waitUntil: 'domcontentloaded' });` |
| `tests/e2e/studio-light-appearance.spec.ts:414` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(page.getByRole('heading', { name: 'Devices', level: 1 })).toBeVisible();` |
| `tests/e2e/studio-shell.spec.ts:32` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `/\/(?:DevicesWorkspace&#124;StemRecordingModal&#124;SliceAudioModal)(?:\.tsx&#124;-[^/]+\.js)/.test(url),` |
| `tests/e2e/studio-shell.spec.ts:35` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await page.getByRole('button', { name: 'Devices', exact: true }).click();` |
| `tests/e2e/studio-shell.spec.ts:36` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(page.getByRole('heading', { name: 'Devices', exact: true })).toBeVisible();` |
| `tests/e2e/studio-shell.spec.ts:37` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `expect(requested.some((url) => /\/DevicesWorkspace(?:\.tsx&#124;-[^/]+\.js)/.test(url))).toBe(true);` |
| `tests/e2e/studio-shell.spec.ts:42` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await page.getByRole('button', { name: 'Devices', exact: true }).click();` |
| `tests/e2e/studio-shell.spec.ts:45` | Remove only workspace assertion/setup; retain shared/MIDI-input assertions | `await expect(page.getByRole('heading', { name: 'Devices', exact: true })).toBeVisible();` |

## Persisted state and PWA audit

- `StudioShell.tsx:43-52` reads the URL hash, including the old Devices route; `routeHash` and browser history are the workspace persistence mechanism. Remove the Devices branch so it takes the existing default Overview path. Add initial-load and history fallback unit coverage; canonicalize the legacy hash to Overview without adding a history entry.
- `deviceSetup.ts:9,276-279` stores `op-patchstudio.devices.setups.v1` in localStorage. This contains mapping setups, not a last-workspace value. With the workspace removed it is unread/inert; preserve stored user data without destructive migration.
- `AppContext.tsx:113,498` currentTab only admits drum/multisample/feedback/library/donate, never Devices. Session serializers and IndexedDB persist project audio/settings, not StudioShell view. No removed-workspace localStorage/IndexedDB selector was found.
- `vite.config.ts:45-60`: precache uses generated glob patterns, no hard-coded Devices chunk list; fresh build must omit the removed bundle. `vite.config.ts:61-72`: PWA manifest start_url `/`, scope `/`, no Devices shortcut/route. Scripts and root configs have no removed-module consumer.
- `.github/workflows/quality.yml`: the 22 functional spec paths do not include the deleted devices-workspace spec. Leave workflow unchanged.

## Mixed planning records (retained)

All three contain substantial surviving Studio, slicing, recording, library, CI or human-validation context; none is solely NINA/OP-XY handoff. Keep unchanged as required, including historical references:

- `.planning/HANDOFF.json` — Studio restoration, HV007 slicing, recording and CI records, plus old Devices and resume-file pointers.
- `.planning/NEW-CHAT-HANDOFF-2026-10-02.md` — project-wide follow-through and retained workflows.
- `.planning/.continue-here.md` — Studio/slicer/recording history and old OPXY continuation pointer.

## Test deletion and assertion inventory

Completed inventory and old/new assertion blocks follow below. Sole-subject files are the four named unit test files and devices-workspace e2e spec. The Devices-only test inside final-coverage-gaps will be removed independently; its surviving tests stay.

## Gates

Implementation/test commits precede the fresh successful build. Gate runs are recorded below as they complete. Visual snapshots are never updated.

## Supplemental pre-deletion audit

- `src/context/AppContext.tsx:460-475` reads cookie `opxy_last_tab` (`src/utils/cookies.ts:40`); an unrecognized value such as `devices` already returns drum. Add a regression for this existing fallback. No change to AppContext behavior.
- `src/styles/studio.css:616` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-connection-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: .75rem; margin: 1rem 0; }`
- `src/styles/studio.css:617` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-setup-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: .75rem; max-width: 650px; margin: 1rem 0; }`
- `src/styles/studio.css:618` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-connection-grid label, .studio-setup-fields label { display: grid; align-content: start; gap: .3rem; min-width: 0; color: var(--studio-system-muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .7rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }`
- `src/styles/studio.css:619` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-connection-grid input, .studio-connection-grid select, .studio-setup-fields input, .studio-setup-fields select { width: 100%; min-width: 0; min-height: 38px; padding: .35rem .5rem; border: 1px solid var(--studio-system-rule); background: var(--studio-system-panel); color: var(--studio-system-graphite); font-family: inherit; font-size: .78rem; font-weight: 400; letter-spacing: 0; text-transform: none; }`
- `src/styles/studio.css:621` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 1px; margin: 1rem 0; border: 1px solid var(--studio-system-rule); background: var(--studio-system-rule); }`
- `src/styles/studio.css:622` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot { display: grid; align-content: start; gap: .65rem; min-width: 0; padding: .85rem; background: var(--studio-system-panel); }`
- `src/styles/studio.css:623` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot[data-slot-enabled="false"] { background: var(--studio-system-recess); }`
- `src/styles/studio.css:624` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot input[type="checkbox"] { accent-color: var(--studio-system-cyan); }`
- `src/styles/studio.css:625` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot-heading { display: flex; justify-content: space-between; align-items: start; gap: .5rem; }`
- `src/styles/studio.css:626` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot-heading h3 { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .78rem; line-height: 1.35; text-transform: uppercase; }`
- `src/styles/studio.css:627` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot-heading label { display: flex; align-items: center; gap: .3rem; white-space: nowrap; font-size: .72rem; }`
- `src/styles/studio.css:628` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot-fields { display: grid; grid-template-columns: minmax(0, 1fr) 5.5rem; gap: .5rem; }`
- `src/styles/studio.css:629` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot > label, .studio-cc-slot-fields label { display: grid; gap: .22rem; min-width: 0; font-size: .72rem; }`
- `src/styles/studio.css:630` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot input:not([type="checkbox"]):not([type="range"]) { width: 100%; min-width: 0; min-height: 34px; padding: .3rem .4rem; border: 1px solid var(--studio-system-rule); background: var(--studio-system-panel); color: var(--studio-system-graphite); }`
- `src/styles/studio.css:631` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot input[type="range"] { width: 100%; accent-color: var(--studio-system-orange); }`
- `src/styles/studio.css:632` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot p { margin: 0; color: var(--studio-system-muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .7rem; }`
- `src/styles/studio.css:633` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `.studio-cc-slot button { justify-self: start; min-height: 36px; }`
- `src/styles/studio-opxy.css:134` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `:root[data-studio-appearance="opxy"][data-studio-theme="light"] .studio-cc-grid { gap: 0; border: 0; background: transparent; }`
- `src/styles/studio-opxy.css:135` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `:root[data-studio-appearance="opxy"][data-studio-theme="light"] .studio-cc-slot { outline: 1px solid var(--studio-system-rule); }`
- `src/styles/studio-opxy.css:193` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `:root[data-studio-appearance="opxy"] .studio-cc-slot input[type="checkbox"],`
- `src/styles/studio-opxy.css:194` → remove Devices-only CC styles; connection-grid/setup-fields have no surviving component consumers and are removed. `:root[data-studio-appearance="opxy"] .studio-cc-slot input[type="range"] { accent-color: var(--studio-system-graphite); }`

No matching OP-PatchStudio vault page exists; avoid expanding the assigned files into vault creation. Lead owns project navigation checkpoint.

CSS follow-up: exact class-name sweep confirms connection-grid and setup-fields occur only in deleted DevicesWorkspace, so their rules are removed too.

## Deleted tests (all generated cases; old lines at base)

Every case below has only the removed module/workspace as its subject. Parameterized cases are expanded explicitly.

| Old file:line | Deleted test | Removed subject |
| --- | --- | --- |
| `src/test/midi/ninaProfile.test.ts:10` | encodes documented NINA patch-volume CC | `ninaProfile.ts` removed in N3 |
| `src/test/midi/ninaProfile.test.ts:10` | encodes documented NINA resonance CC | `ninaProfile.ts` removed in N3 |
| `src/test/midi/ninaProfile.test.ts:10` | encodes documented NINA cutoff CC | `ninaProfile.ts` removed in N3 |
| `src/test/midi/ninaProfile.test.ts:10` | encodes documented NINA drive CC | `ninaProfile.ts` removed in N3 |
| `src/test/midi/ninaProfile.test.ts:24` | rejects an unknown parameter, non-integer value, and channel outside 1 to 16 | `ninaProfile.ts` removed in N3 |
| `src/test/midi/ninaProfile.test.ts:31` | validates desired values against the static profile range | `ninaProfile.ts` removed in N3 |
| `src/test/midi/ninaProfile.test.ts:45` | exposes only the documented v1 controls and Cutoff safe test value | `ninaProfile.ts` removed in N3 |
| `src/test/midi/ccProfile.test.ts:5` | starts custom setups empty and NINA as an editable four-control template | `ccProfile.ts` removed in N3 |
| `src/test/midi/ccProfile.test.ts:21` | builds only enabled, validated messages and rejects duplicate controllers | `ccProfile.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:47` | round-trips a v2 generic eight-slot setup while preserving v1 NINA imports | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:67` | accepts only the exact v1 NINA computer-side setup shape | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:76` | round trips through a stable canonical export | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects malformed JSON | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects non-object JSON | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects forward schema version | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects wrong profile | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects wrong profile version | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects missing field | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects unknown top-level field | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects invalid channel | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects fractional channel | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects blank setup name | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects overlong setup name | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects invalid timestamp | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects impossible timestamp | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects missing desired key | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects unknown desired key | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects out-of-range desired value | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects fractional desired value | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects unknown output hint field | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:97` | rejects wrong output hint field type | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:163` | validates runtime values before serialization | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:174` | uses only the dedicated setup key and persists validated setups | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:190` | rejects an invalid save before making any storage call | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:200` | rejects a sparse setup array before replacing valid storage | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:211` | rejects a failed import before replacing active or stored setups | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:233` | rejects invalid stored array data without attempting a replacement write | `deviceSetup.ts` removed in N3 |
| `src/test/midi/deviceSetup.test.ts:247` | propagates storage access exceptions | `deviceSetup.ts` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:262` | maps a custom synth with eight editable slots and sends only enabled CCs on the chosen route | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:289` | does not send a custom CC while the enabled mapping contains duplicate controllers | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:307` | does not request MIDI or send while entering, saving, importing, or loading a setup | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:334` | requires route reconfirmation after loading a saved setup before any CC can be sent | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:348` | does not treat choosing an output and channel as route confirmation | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:371` | keeps slider gestures silent until the route is explicitly confirmed | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:404` | does not claim a capture lease exists when no capture owns the route | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:412` | requires an explicit channel and encodes explicit channel 1 and 16 choices | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:445` | sends slider user gestures but keeps setup loading and number-field edits silent | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:474` | resets the channel to unresolved when the user chooses a new output | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:496` | shows an unsupported-browser state without requesting MIDI | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:506` | clears a stale output selection and disables sends when the port disappears | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:524` | renders exact incoming and outgoing monitor content without relaying incoming bytes | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:576` | preserves current values and saved setups after an invalid import | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:595` | merges a delayed valid import against a setup saved after reading began | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:622` | retains both imports when concurrent file reads complete out of order | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:647` | omits blank optional output metadata when saving through the real setup store | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:669` | reactively disables a leased route with its owner and re-enables it after release | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:698` | invalidates Apply and hardware readiness when the selected output remains but disconnects | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:721` | previews the exact four Apply messages and sends them sequentially only after confirmation | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:752` | stops a pending multi-message Apply when the channel changes mid-send | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:776` | stops a pending multi-message Apply when a loaded setup changes the channel mid-send | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:799` | invalidates a frozen Apply when an injected real session changes output externally | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:823` | selects a safe hardware-test control and value with Cutoff 64 as the default | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:859` | cancels an undispatched real-session hardware test when the channel changes before the port opens | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:889` | cancels the undispatched first real-session Apply CC on channel change while the port is opening | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:889` | cancels the undispatched first real-session Apply CC on profile change while the port is opening | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:889` | cancels the undispatched first real-session Apply CC on setup load while the port is opening | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:942` | cancels a real-session Apply CC waiting on send cadence when the channel changes | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:975` | invalidates a prepared Apply and hardware receipt when a same-ID port object is replaced | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:1004` | requires a local decision before deleting a saved setup and keeps Cancel byte-silent | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:1025` | preserves the saved setup on a storage failure and allows an explicit retry | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:1046` | keeps save, rename, delete, profile, and port changes byte-silent | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:1068` | creates a download only after explicit Export and never sends | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:1088` | unsubscribes and disposes the MIDI session after unmount | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `src/test/components/DevicesWorkspace.test.tsx:1100` | mounts from StudioShell outside MainTabs without changing the editor tab or requesting MIDI | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |
| `tests/e2e/devices-workspace.spec.ts:16` | Devices keeps setup actions silent, honors route locks, and rejects a stale selected output | `DevicesWorkspace / useDevicesWorkspace` removed in N3 |

File totals: `src/test/midi/ninaProfile.test.ts`: 7; `src/test/midi/ccProfile.test.ts`: 2; `src/test/midi/deviceSetup.test.ts`: 29; `src/test/components/DevicesWorkspace.test.tsx`: 36; `tests/e2e/devices-workspace.spec.ts`: 1. Total removed unit cases: 74; dedicated e2e cases: 1.

Devices-only embedded test: `tests/e2e/final-coverage-gaps.spec.ts:302-349` tested CC-slot editing, enabled counts, collapse persistence and byte-silent setup, all implemented by the removed workspace. All other tests in that file remain.

## Edited tests: final old/new side by side

Every changed block below compares `9845ef2` with final source, including setup, names and all removed assertions. `∅` means no replacement. Only removed Devices/gear subjects are deleted. Transfer replaces Devices for reload/history and appearance-keyboard preconditions; Overview replaces Devices in the transfer round trip, keeping its exact name/value checks. Secondary-shortcut position follows the surviving row, while its strict height bound remains 96px. General MIDI-input file-entry/settings specs are unchanged. Reviewer approval under Test integrity remains lead-owned.

### `src/test/components/AutoSamplingPanel.test.tsx`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `174-174`<br><code>        /MIDI output is busy with Devices or track capture/i,</code> | `174-174`<br><code>        /MIDI output is busy with track capture/i,</code> |

### `src/test/components/StemRecordingModal.test.tsx`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `207-207`<br><code>        await screen.findByText(/MIDI output is busy with Devices or automatic sampling/i),</code> | `207-207`<br><code>        await screen.findByText(/MIDI output is busy with automatic sampling/i),</code> |

### `src/test/components/StudioShell.test.tsx`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `43-43`<br><code>    expect(screen.getByRole(&#x27;button&#x27;, { name: &#x27;Devices&#x27; })).toBeInTheDocument();</code> | `43-43`<br><code>    expect(screen.queryByRole(&#x27;button&#x27;, { name: &#x27;Devices&#x27; })).not.toBeInTheDocument();</code> |
| `59-59`<br><code>  it(&#x27;renders one launch surface with four diagrammed modules, External gear and secondary shortcuts&#x27;, () =&gt; {</code> | `59-59`<br><code>  it(&#x27;renders one launch surface with four diagrammed modules and secondary shortcuts&#x27;, () =&gt; {</code> |
| `113-114`<br><code>      within(launch).getByRole(&#x27;button&#x27;, { name: &#x27;External gear Open devices&#x27; }),<br>    ).toBeInTheDocument();</code> | `113-114`<br><code>      within(launch).queryByRole(&#x27;button&#x27;, { name: &#x27;External gear Open devices&#x27; }),<br>    ).not.toBeInTheDocument();</code> |
| ∅ | `124-157`<br><code><br>  it(&#x27;falls back to Overview when reloading a saved Devices route&#x27;, () =&gt; {<br>    window.history.replaceState(null, &#x27;&#x27;, &#x27;#/studio/devices&#x27;);<br>    const historyLength = window.history.length;<br>    render(&lt;StudioShell /&gt;);<br><br>    expect(<br>      screen.getByRole(&#x27;heading&#x27;, { level: 1, name: &#x27;What are you working on?&#x27; }),<br>    ).toBeInTheDocument();<br>    expect(window.location.hash).toBe(&#x27;#/studio/overview&#x27;);<br>    expect(window.history.length).toBe(historyLength);<br>    expect(studio.state.currentTab).toBe(&#x27;drum&#x27;);<br>  });<br><br>  it.each([&#x27;popstate&#x27;, &#x27;hashchange&#x27;])(<br>    &#x27;falls back from a stale Devices history entry on %s&#x27;,<br>    (event) =&gt; {<br>      render(&lt;StudioShell /&gt;);<br>      fireEvent.click(screen.getByRole(&#x27;button&#x27;, { name: &#x27;Transfer&#x27; }));<br>      window.history.pushState(null, &#x27;&#x27;, &#x27;#/studio/devices&#x27;);<br>      const historyLength = window.history.length;<br>      fireEvent(window, new Event(event));<br><br>      expect(<br>        screen.getByRole(&#x27;heading&#x27;, { level: 1, name: &#x27;What are you working on?&#x27; }),<br>      ).toBeInTheDocument();<br>      expect(window.location.hash).toBe(&#x27;#/studio/overview&#x27;);<br>      expect(window.history.length).toBe(historyLength);<br>      expect(screen.getByRole(&#x27;button&#x27;, { name: &#x27;Overview&#x27; })).toHaveAttribute(<br>        &#x27;aria-current&#x27;,<br>        &#x27;page&#x27;,<br>      );<br>    },<br>  );</code> |
| `168-173`<br><code>  it(&#x27;routes External gear to Devices and the secondary shortcuts to Library and Transfer&#x27;, () =&gt; {<br>    render(&lt;StudioShell /&gt;);<br>    fireEvent.click(screen.getByRole(&#x27;button&#x27;, { name: &#x27;External gear Open devices&#x27; }));<br>    expect(window.location.hash).toBe(&#x27;#/studio/devices&#x27;);<br><br>    fireEvent.click(screen.getByRole(&#x27;button&#x27;, { name: &#x27;Overview&#x27; }));</code> | `202-203`<br><code>  it(&#x27;routes the secondary shortcuts to Library and Transfer&#x27;, () =&gt; {<br>    render(&lt;StudioShell /&gt;);</code> |

### `src/test/context/legacyDevicesTab.test.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| ∅ | `1-14`<br><code>import { afterEach, expect, it, vi } from &#x27;vitest&#x27;;<br>import { COOKIE_KEYS, cookieUtils } from &#x27;../../utils/cookies&#x27;;<br><br>afterEach(() =&gt; {<br>  cookieUtils.removeCookie(COOKIE_KEYS.LAST_TAB);<br>  vi.resetModules();<br>});<br><br>it(&#x27;defaults a persisted Devices tab cookie to the drum workspace&#x27;, async () =&gt; {<br>  cookieUtils.setCookie(COOKIE_KEYS.LAST_TAB, &#x27;devices&#x27;, 30);<br>  vi.resetModules();<br>  const { initialState } = await import(&#x27;../../context/AppContext&#x27;);<br>  expect(initialState.currentTab).toBe(&#x27;drum&#x27;);<br>});</code> |

### `tests/e2e/exhaustive-surfaces.spec.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `155-155`<br><code>  await expect(page.getByText(/^Loading (workspace&#124;devices&#124;feedback&#124;support)…$/)).toHaveCount(0);</code> | `155-155`<br><code>  await expect(page.getByText(/^Loading (workspace&#124;feedback&#124;support)…$/)).toHaveCount(0);</code> |
| `288-288`<br><code>const workspaceNav = (page: Page, name: &#x27;Overview&#x27; &#124; &#x27;Library&#x27; &#124; &#x27;Transfer&#x27; &#124; &#x27;Devices&#x27;) =&gt;</code> | `288-288`<br><code>const workspaceNav = (page: Page, name: &#x27;Overview&#x27; &#124; &#x27;Library&#x27; &#124; &#x27;Transfer&#x27;) =&gt;</code> |
| `447-453`<br><code>  await workspaceNav(page, &#x27;Devices&#x27;).click();<br>  await expect(page.getByRole(&#x27;heading&#x27;, { level: 1, name: &#x27;Devices&#x27; })).toBeVisible();<br>  await expect(page.getByRole(&#x27;button&#x27;, { name: &#x27;Enable MIDI&#x27;, exact: true })).toBeEnabled();<br>  await expect(page.getByRole(&#x27;combobox&#x27;, { name: &#x27;MIDI output&#x27;, exact: true })).toBeDisabled();<br>  await expect(page.getByRole(&#x27;combobox&#x27;, { name: &#x27;MIDI channel&#x27;, exact: true })).toBeDisabled();<br>  await expect(page.getByText(/No MIDI events yet/)).toBeVisible();<br>  await s.capture(&#x27;devices-no-device&#x27;);</code> | `447-447`<br><code>  await workspaceNav(page, &#x27;Overview&#x27;).click();</code> |
| `790-790`<br><code>        test(&#x27;overview, source choices, help, transfer and devices keep the chosen task&#x27;, async ({</code> | `784-784`<br><code>        test(&#x27;overview, source choices, help, and transfer keep the chosen task&#x27;, async ({</code> |
| `912-914`<br><code>    await workspaceNav(page, &#x27;Devices&#x27;).click();<br>    await expect(page.getByRole(&#x27;heading&#x27;, { level: 1, name: &#x27;Devices&#x27; })).toBeVisible();<br>    await s.capture(&#x27;devices-no-device&#x27;);</code> | ∅ |
| `952-952`<br><code>    const positions = [&#x27;Help&#x27;, &#x27;Devices&#x27;, &#x27;Transfer&#x27;, &#x27;Library&#x27;, &#x27;Overview&#x27;].map((name) =&gt;</code> | `943-943`<br><code>    const positions = [&#x27;Help&#x27;, &#x27;Transfer&#x27;, &#x27;Library&#x27;, &#x27;Overview&#x27;].map((name) =&gt;</code> |

### `tests/e2e/final-coverage-gaps.spec.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `302-350`<br><code>test(&#x27;Devices: Edit CC mapping opens the slot editor, edits update the enabled count, and collapsing keeps them&#x27;, async ({<br>  page,<br>  guard,<br>}) =&gt; {<br>  await page.goto(&#x27;/#/studio/devices&#x27;);<br>  await expect(page.getByRole(&#x27;heading&#x27;, { level: 1, name: &#x27;Devices&#x27; })).toBeVisible();<br>  const mapping = page<br>    .locator(&#x27;details.studio-advanced-disclosure&#x27;)<br>    .filter({ has: page.locator(&#x27;summary&#x27;, { hasText: &#x27;Edit CC mapping&#x27; }) });<br>  const summary = mapping.locator(&#x27;summary&#x27;),<br>    slotOne = mapping.getByRole(&#x27;checkbox&#x27;, { name: &#x27;Enable CC slot 1&#x27;, exact: true });<br>  const enabledCount = async () =&gt;<br>    Number((await summary.innerText()).match(/(\d+) of \d+ enabled/)?.[1] ?? NaN);<br>  await expect(mapping).toHaveJSProperty(&#x27;open&#x27;, false);<br>  await expect(slotOne).toBeHidden();<br><br>  await summary.click();<br>  await expect(mapping).toHaveJSProperty(&#x27;open&#x27;, true);<br>  await expect(slotOne).toBeVisible();<br>  await expect(mapping.getByRole(&#x27;checkbox&#x27;, { name: /^Enable CC slot \d+$/ })).toHaveCount(8);<br><br>  const started = await enabledCount(),<br>    wasEnabled = await slotOne.isChecked();<br>  expect(Number.isNaN(started)).toBe(false);<br>  await slotOne.click();<br>  await expect<br>    .poll(enabledCount, { message: &#x27;the summary counts the toggled slot&#x27; })<br>    .toBe(started + (wasEnabled ? -1 : 1));<br>  await slotOne.click();<br>  await expect.poll(enabledCount).toBe(started);<br>  await mapping.getByLabel(&#x27;CC slot 1 label&#x27;, { exact: true }).fill(&#x27;Gap cutoff&#x27;);<br>  await expect(<br>    mapping.getByRole(&#x27;heading&#x27;, { level: 3, name: &#x27;Slot 1 / Gap cutoff&#x27;, exact: true }),<br>  ).toBeVisible();<br><br>  await summary.click();<br>  await expect(mapping).toHaveJSProperty(&#x27;open&#x27;, false);<br>  await expect(slotOne).toBeHidden();<br>  await summary.click();<br>  await expect(<br>    mapping.getByLabel(&#x27;CC slot 1 label&#x27;, { exact: true }),<br>    &#x27;collapsing the editor keeps the edit&#x27;,<br>  ).toHaveValue(&#x27;Gap cutoff&#x27;);<br>  expect(await enabledCount()).toBe(started);<br>  expect(guard.deviceRequests, &#x27;editing the mapping asks for no device and sends no MIDI&#x27;).toEqual(<br>    [],<br>  );<br>});<br></code> | ∅ |

### `tests/e2e/remaining-surfaces.spec.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `150-150`<br><code>  await expect(page.getByText(/^Loading (workspace&#124;devices&#124;feedback&#124;support)…$/)).toHaveCount(0);</code> | `150-150`<br><code>  await expect(page.getByText(/^Loading (workspace&#124;feedback&#124;support)…$/)).toHaveCount(0);</code> |

### `tests/e2e/studio-appearance.spec.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `166-180`<br><code><br>    // The hardware gear strip is a black chassis in both brightness schemes.<br>    for (const scheme of [&#x27;light&#x27;, &#x27;dark&#x27;] as const) {<br>      await theme.selectOption(scheme);<br>      const luminance = await page.locator(&#x27;.studio-launch-gear&#x27;).evaluate((element) =&gt; {<br>        const style = getComputedStyle(element);<br>        const source =<br>          style.backgroundImage !== &#x27;none&#x27; ? style.backgroundImage : style.backgroundColor;<br>        const [r, g, b] = (source.match(/\d+(\.\d+)?/g) ?? [&#x27;255&#x27;, &#x27;255&#x27;, &#x27;255&#x27;])<br>          .slice(0, 3)<br>          .map(Number);<br>        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;<br>      });<br>      expect(luminance, `${scheme} gear strip`).toBeLessThan(0.15);<br>    }</code> | ∅ |
| `379-379`<br><code>      .getByRole(&#x27;button&#x27;, { name: &#x27;Devices&#x27;, exact: true })</code> | `364-364`<br><code>      .getByRole(&#x27;button&#x27;, { name: &#x27;Transfer&#x27;, exact: true })</code> |
| `560-560`<br><code>      for (const route of [&#x27;library&#x27;, &#x27;transfer&#x27;, &#x27;devices&#x27;, &#x27;drum&#x27;, &#x27;multisample&#x27;]) {</code> | `545-545`<br><code>      for (const route of [&#x27;library&#x27;, &#x27;transfer&#x27;, &#x27;drum&#x27;, &#x27;multisample&#x27;]) {</code> |

### `tests/e2e/studio-design-contract.spec.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `79-79`<br><code>  test(&#x27;desktop: one horizontal header, one launch row, gear strip, then secondary shortcuts&#x27;, async ({</code> | `79-79`<br><code>  test(&#x27;desktop: one horizontal header, one launch row, then secondary shortcuts&#x27;, async ({</code> |
| `89-89`<br><code>    await expect(primary).toHaveText([&#x27;Overview&#x27;, &#x27;Library&#x27;, &#x27;Transfer&#x27;, &#x27;Devices&#x27;]);</code> | `89-89`<br><code>    await expect(primary).toHaveText([&#x27;Overview&#x27;, &#x27;Library&#x27;, &#x27;Transfer&#x27;]);</code> |
| `150-151`<br><code>    const gear = launch.getByRole(&#x27;button&#x27;, { name: &#x27;External gear Open devices&#x27; });<br>    const gearBox = await box(gear);</code> | ∅ |
| `157-166`<br><code>    expect(gearBox.y).toBeGreaterThan(row.bottom);<br>    expect(Math.abs(gearBox.x - row.left)).toBeLessThanOrEqual(2);<br>    expect(Math.abs(gearBox.x + gearBox.width - row.right)).toBeLessThanOrEqual(2);<br>    expect(gearBox.height).toBeLessThan(moduleBoxes[0].height);<br>    const gearLuminance = await gear.evaluate((element) =&gt; {<br>      const [r, g, b] = getComputedStyle(element).backgroundColor.match(/\d+/g)!.map(Number);<br>      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;<br>    });<br>    expect(gearLuminance, &#x27;External gear is a dark strip&#x27;).toBeLessThan(0.15);<br></code> | ∅ |
| `172-172`<br><code>    expect(libraryBox.y).toBeGreaterThan(gearBox.y + gearBox.height);</code> | `160-160`<br><code>    expect(libraryBox.y).toBeGreaterThan(row.bottom);</code> |
| `174-174`<br><code>    expect(libraryBox.height).toBeLessThan(gearBox.height);</code> | `162-163`<br><code>    // Preserve the old 96px gear-strip compactness bound after that strip&#x27;s removal.<br>    expect(libraryBox.height).toBeLessThan(96);</code> |
| `200-200`<br><code>      &#x27;External gear Open devices&#x27;,</code> | ∅ |
| `212-212`<br><code>    await page.keyboard.press(backward);</code> | ∅ |
| `274-276`<br><code>    await launch.getByRole(&#x27;button&#x27;, { name: &#x27;External gear Open devices&#x27; }).click();<br>    await expect(page).toHaveURL(/#\/studio\/devices$/);<br>    await expect(page.getByRole(&#x27;heading&#x27;, { name: &#x27;Devices&#x27;, exact: true })).toBeVisible();</code> | ∅ |

### `tests/e2e/studio-light-appearance.spec.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `363-363`<br><code>      test(&#x27;overview, create, transfer, devices and help&#x27;, async ({ page }) =&gt; {</code> | `363-363`<br><code>      test(&#x27;overview, create, transfer and help&#x27;, async ({ page }) =&gt; {</code> |
| `412-416`<br><code><br>        await page.goto(&#x27;/#/studio/devices&#x27;, { waitUntil: &#x27;domcontentloaded&#x27; });<br>        await expect(page.getByRole(&#x27;heading&#x27;, { name: &#x27;Devices&#x27;, level: 1 })).toBeVisible();<br>        await check(page, `devices-${width}`);<br>        await noHorizontalOverflow(page, &#x27;devices&#x27;);</code> | ∅ |

### `tests/e2e/studio-shell.spec.ts`

| Old line(s) / code | Final new line(s) / code |
| --- | --- |
| `26-26`<br><code>test(&#x27;overview defers device and recording workspaces until requested&#x27;, async ({ page }) =&gt; {</code> | `26-26`<br><code>test(&#x27;overview defers recording workspaces until requested&#x27;, async ({ page }) =&gt; {</code> |
| `32-32`<br><code>      /\/(?:DevicesWorkspace&#124;StemRecordingModal&#124;SliceAudioModal)(?:\.tsx&#124;-[^/]+\.js)/.test(url),</code> | `32-32`<br><code>      /\/(?:StemRecordingModal&#124;SliceAudioModal)(?:\.tsx&#124;-[^/]+\.js)/.test(url),</code> |
| `35-37`<br><code>  await page.getByRole(&#x27;button&#x27;, { name: &#x27;Devices&#x27;, exact: true }).click();<br>  await expect(page.getByRole(&#x27;heading&#x27;, { name: &#x27;Devices&#x27;, exact: true })).toBeVisible();<br>  expect(requested.some((url) =&gt; /\/DevicesWorkspace(?:\.tsx&#124;-[^/]+\.js)/.test(url))).toBe(true);</code> | ∅ |
| `42-43`<br><code>  await page.getByRole(&#x27;button&#x27;, { name: &#x27;Devices&#x27;, exact: true }).click();<br>  await expect(page).toHaveURL(/#\/studio\/devices$/);</code> | `39-40`<br><code>  await page.getByRole(&#x27;button&#x27;, { name: &#x27;Transfer&#x27;, exact: true }).click();<br>  await expect(page).toHaveURL(/#\/studio\/transfer$/);</code> |
| `45-45`<br><code>  await expect(page.getByRole(&#x27;heading&#x27;, { name: &#x27;Devices&#x27;, exact: true })).toBeVisible();</code> | `42-44`<br><code>  await expect(<br>    page.getByRole(&#x27;heading&#x27;, { name: &#x27;Back up and transfer&#x27;, exact: true }),<br>  ).toBeVisible();</code> |

## Verification preflight

Focused unit run first failed only in the new cookie test teardown (`deleteCookie` does not exist). Corrected it to the existing `removeCookie` API; `/tmp/n3-focused-unit-fixed.log`: 2 files / 17 tests passed, exit 0. No production behavior or prior assertion changed to address that test error.

## Busy-output message assertions

First full `npm run check`: typecheck/lint passed, unit 2 failed / 1,278 passed (123 files). Both failures were exact expectations of the removed workspace name in busy-route messages. Correct only that removed name, keeping no-capture/no-engine/no-MIDI and lease-owner assertions unchanged. Log `/tmp/n3-check.log`; build did not run because unit exited 1.

| Old file:line / assertion | New assertion |
| --- | --- |
| `src/test/components/AutoSamplingPanel.test.tsx:174` / `MIDI output is busy with Devices or track capture` | `MIDI output is busy with track capture` |
| `src/test/components/StemRecordingModal.test.tsx:207` / `MIDI output is busy with Devices or automatic sampling` | `MIDI output is busy with automatic sampling` |

The setup still exercises the retained `devices` route-owner type; no routeLease/browserSession behavior or tests changed.

## Retained behavior and source boundaries

`routeLease.ts`, `browserSession.ts` and their unit tests are byte-for-byte unchanged from base. General MIDI selectors, useWebMidi, recording device pickers, auto-sampling routing profiles and all recording/stem test files remain, except the two obsolete busy-message workspace names shown above. No snapshot, `.github/`, STATUS or output artifact has been staged.

## Chromium first gate and keyboard traversal correction

First full production Chromium: **277 passed / 1 failed / 0 flaky / 6 existing skips**, exit 1 (129.5s). Failure: `studio-design-contract.spec.ts:170`, Open kit focus at new line 203. Forward keyboard-order/focus-outline assertions all passed; the old four reverse key presses still counted the now-removed External gear stop and overshot to Setup guide. Root cause is test setup, not a product keyboard failure. Logs/JSON: `/tmp/n3-gates/chromium.log`, `/tmp/n3-gates/chromium.json`. Preserve this failed run.

| Old base block | New block | Preserved outcome |
| --- | --- | --- |
| `tests/e2e/studio-design-contract.spec.ts:212-215`: four `page.keyboard.press(backward)` calls (back from Transfer via Library, External gear, tracks to Open kit) | Three identical calls (Library, tracks, Open kit); only the traversal of the deleted gear button is removed | Exact Open kit focus, Enter activation, drum URL and Drum keyboard visibility assertions unchanged |

Five tracked output/playwright PNGs were regenerated by the full suite; restored only those test-generated changes to HEAD because the initial tracked tree was clean. The pre-existing untracked output directory is preserved. No output is committed.

Focused unchanged design-contract assertions after traversal correction: **11 passed / 0 failed**, exit 0; `/tmp/n3-keyboard-fixed.log`.

## Integrated local gate (final source)

After committed keyboard setup correction (`80b6b57`), fresh `npm run check` exits 0: typecheck/lint, **123 files / 1,280 unit tests passed**, production build and PWA verify. Log `/tmp/n3-integrated-check.log`. `npm run format:check` exits 0 (`/tmp/n3-integrated-format.log`). The 1,350 baseline units minus 74 removed module/workspace cases plus four new persisted-state cases equals 1,280.

PWA: 89 unique precache URLs and ten revisioned stable public assets verified. Generated manifest/precache contain no Devices route or bundle. No hard-coded precache/manifest edits were needed. General root configs and public/index entry points have no workspace consumers; the recordingFakeDeviceSetup globalSetup references are unrelated and preserved.

Browser gates run serially without concurrent rebuilding. Full Chromium uses production, four workers, zero retries. Functional profiles use exactly the 22 current quality.yml paths and existing `--global-timeout=900000 --max-failures=15`, four workers, zero retries. Exact argv/env and totals are saved in `/tmp/n3-final-gates/results.json`; each profile has a separate log and Playwright JSON in that directory. The initial failed Chromium run stays separately preserved in `/tmp/n3-gates/`.

## Earlier green browser run (superseded by final closeout below)

- Full production Chromium: **278 passed / 0 failed / 0 flaky / 6 existing skips**, exit 0, 127.5 s. `/tmp/n3-final-gates/chromium.log` and `.json`. Baseline 280 passes minus the dedicated Devices e2e and embedded CC-mapping case equals 278; no new skip.

## Assertion-integrity self-audit correction

Before closeout, rejected the intermediate `libraryBox.height < moduleBoxes[0].height` replacement: that could relax surviving shortcut compactness. The removed strip had a 96px minimum height (`9845ef2:src/styles/studio.css:429`) and was 96px in the desktop layout. The final assertion is `libraryBox.height < 96`, preserving (and for a hypothetical taller old strip, tightening) the old bound. It does not accept a shortcut merely because it is shorter than a tall module. Current design contract records that bound. No product change. Final gates will be rerun after this committed assertion correction; previous runs remain evidence for their then-current version.

## Visual gate — failure inventory; no baselines updated

`CI=1 npm run test:visual -- --reporter=list,json`, exit 1: **0 passed / 12 failed / 0 flaky / 0 skipped**. Existing config has retries 0 and `updateSnapshots: none`. Log `/tmp/n3-final-gates/visual.log`, JSON `/tmp/n3-final-gates/visual.json`. Preserved actual/diff/context files: `/var/folders/n_/kgk37h094z16p5wjwdyv1qpr0000gn/T/n3-visual-evidence-lzniiync/visual/`. Existing expected files remain unchanged in tests/visual. No refresh was attempted.

| Failed baseline | Observed difference and N3 cause |
| --- | --- |
| `launch-desktop-light-chromium-darwin.png` | Devices label and External gear strip removed; shortcuts/footer move up; full-page height 1150 → 1038px (112px shorter). |
| `drum-empty-desktop-light-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=535–586, y=50–57; workbench dimensions and body remain unchanged. |
| `drum-desktop-light-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=535–586, y=50–57; workbench dimensions and body remain unchanged. |
| `launch-narrow-light-chromium-darwin.png` | Devices label and External gear strip removed; shortcuts/footer move up; full-page height 2618 → 2416px (202px shorter). |
| `drum-empty-narrow-light-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=274–325, y=186–193; workbench dimensions and body remain unchanged. |
| `drum-narrow-light-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=274–325, y=186–193; workbench dimensions and body remain unchanged. |
| `launch-desktop-dark-chromium-darwin.png` | Devices label and External gear strip removed; shortcuts/footer move up; full-page height 1150 → 1038px (112px shorter). |
| `drum-empty-desktop-dark-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=535–586, y=50–57; workbench dimensions and body remain unchanged. |
| `drum-desktop-dark-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=535–586, y=50–57; workbench dimensions and body remain unchanged. |
| `launch-narrow-dark-chromium-darwin.png` | Devices label and External gear strip removed; shortcuts/footer move up; full-page height 2618 → 2416px (202px shorter). |
| `drum-empty-narrow-dark-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=274–325, y=186–193; workbench dimensions and body remain unchanged. |
| `drum-narrow-dark-chromium-darwin.png` | Removed Devices nav label only; highlighted diff bounds x=274–325, y=186–193; workbench dimensions and body remain unchanged. |

Diff classification is backed by all 12 diff images/pixel bounds (`/tmp/n3-visual-summary.json`) and direct inspection of the desktop-empty diff. These are expected N3 product changes; only the lead may refresh reviewed CI baselines. Visual source/CSS is identical to the final product source (subsequent compactness correction changes tests/docs only).

## Protected-suite totals

All run after the successful fresh build, on the final product source, and after `cb7cb93` (the later test/docs-only correction). Synthetic audio/MIDI does not establish hardware acceptance.

| Gate | Passed | Failed | Flaky | Skipped | Exit / log |
| --- | --- | --- | --- | --- | --- |
| storage | 5 | 0 | 0 | 0 | 0 / `/tmp/n3-final-gates/storage.log` |
| dev-origin | 1 | 0 | 0 | 0 | 0 / `/tmp/n3-final-gates/dev-origin.log` |
| recording | 5 | 0 | 0 | 0 | 0 / `/tmp/n3-final-gates/recording.log` |
| stem | 1 | 0 | 0 | 0 | 0 / `/tmp/n3-final-gates/stem.log` |

Commands are unchanged from N1: `npm run test:e2e:storage-integration -- --project=chromium`; `npm run test:e2e:dev-origin`; `npm run test:e2e:recording`; `PLAYWRIGHT_FAKE_AUDIO_FILE=/tmp/opstudio-ci-stem-audio.wav PLAYWRIGHT_STEM_FAKE_DEVICE=1 npx playwright test --config=playwright.stem-recording.config.ts`. Reporter-only `--reporter=list,json` records totals; recording script sets its existing explicit fake-audio path. Exact argv/env are in `/tmp/n3-final-gates/results.json`.

## Final closeout gates (supersede earlier full/functional runs)

Final implementation/test head: `cb7cb93a0c269a17ccf3b4153872fb0def58be92`. The only later change is this report. After that head, fresh `npm run check` PASS (typecheck/lint, **123 unit files / 1,280 unit tests**, build/PWA verify), and `npm run format:check` PASS. Logs `/tmp/n3-closeout-check.log` and `/tmp/n3-closeout-format.log`; both exit 0.

The full/functional browser gates below all ran after this fresh build on the final committed assertion set. Exact argv/env and machine-readable totals: `/tmp/n3-closeout-gates/results.json`; the literal 22 workflow paths: `/tmp/n3-closeout-gates/functional-specs.json`. No deleted spec occurs in that list; `.github/` is unchanged.

| Gate | Passed | Failed | Flaky | Existing skips | Exit / evidence |
| --- | --- | --- | --- | --- | --- |
| chromium | 278 | 0 | 0 | 6 | 0 / `/tmp/n3-closeout-gates/chromium.log` and `.json` |
| functional-firefox | 89 | 0 | 0 | 1 | 0 / `/tmp/n3-closeout-gates/functional-firefox.log` and `.json` |
| functional-webkit | 90 | 0 | 0 | 0 | 0 / `/tmp/n3-closeout-gates/functional-webkit.log` and `.json` |
| functional-Mobile-Chrome | 83 | 0 | 0 | 7 | 0 / `/tmp/n3-closeout-gates/functional-Mobile-Chrome.log` and `.json` |
| functional-Mobile-Safari | 83 | 0 | 0 | 7 | 0 / `/tmp/n3-closeout-gates/functional-Mobile-Safari.log` and `.json` |

The protected/visual runs above cover the identical final product source/CSS, after the final test/docs-only commit. They do not import the changed design-contract spec. Storage **5/0/0**, dev-origin **1/0/0**, recording **5/0/0**, stem **1/0/0** (passed/failed/flaky), all exit 0 and no skips. Visual **0/12/0**, exit 1; all 12 failure names/reasons and preserved image paths are listed above. Nothing is represented as visually accepted.

## Commit inventory

| SHA | Concern |
| --- | --- |
| `aa8e3486d74a868d71c57c84dc924a7e6c15e4f4` | Remove NINA Devices modules, dedicated tests and handoff docs |
| `3a9afdd36451292e7e984742c85003c62e46d653` | Remove Devices navigation, launch entry and route wiring |
| `7b5a021db4899bd51f9e4ddc93b5c02e6dbae5ac` | Preserve surviving test journeys after Devices removal |
| `d49e1160cf5e21f5f335d5aa5c6e366687b475b3` | Record N3 consumer audit and test deletion evidence |
| `480d89b5d6f989dc93361889892b19b5f91d6fb2` | Align retained busy-output tests with removed Devices label |
| `80b6b5738bfcbf26ff2e31796c33e8f4ae842555` | Remove obsolete Devices keyboard traversal from launch test |
| `cb7cb93a0c269a17ccf3b4153872fb0def58be92` | Preserve shortcut compactness bound after gear-strip removal |

This closeout report is committed separately after these implementation/test commits. No push.

## Final boundary audit and handoff

- All 28 removed exported symbols have zero remaining source/test/script/workflow consumers (exact word-boundary sweep). The only remaining product references to the workspace are the intentional legacy-route fallback and the unchanged route-owner type. General MIDI/audio “devices” and NINA routing-example IDs survive as required.
- No change from base to `routeLease.ts`, `browserSession.ts`, their tests, general MIDI selectors/useWebMidi, `.github/`, tests/visual (including every baseline), STATUS.md, or the three mixed planning records.
- Four test-generated verification assets (auto-sampling desktop/narrow PNGs and synthetic project/preset exports) and five output/playwright PNGs were restored to their original HEAD bytes after verification. No output or generated evidence is committed; the pre-existing untracked output directory is retained.
- No other model CLI, delegate, push, snapshot update, real-device operation or STATUS update was used.
- Worker did not perform cold reviews or claim harness completion. Lead must approve the full deleted-test list and every old/new assertion under Test integrity, run cold SPEC/STANDARDS review on the integrated diff, refresh only reviewed CI visual baselines, and own CI/status integration.
