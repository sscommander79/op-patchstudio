# N3 — remove Devices workspace and OP-XY handoff

Base: `9845ef224848163382baa806b131ea1363d9899d`, branch `harness/studio-landing`.

**Worker outcome (cold-review repair):** all requested findings addressed; fresh G-local, formatting, full Chromium, all four workflow functional profiles and CI-mode visual gate PASS. See the final cold-review repair totals below; these supersede earlier visual failures. Lead-owned cold re-review, integration and N3 acceptance remain pending. No hardware acceptance is claimed.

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
| `docs/superpowers/plans/2026-09-05-auto-multisampling.md:35` | Retain (NINA as routing example) | `User selects one NINA patch and checks a one-note recording through Digitakt II, then a short range and OP-XY transfer/playback. Repeat with one Ableton stock synth through configured virtual routes. Listen for attack truncation, tail overlap, pitch/root errors and clipping. Direct upload and wider automation remain outside this first version.` |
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
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md:16` | Retain (NINA as routing example) | `- NINA remains an unvalidated test device; do not make claims that a generic external-synth mapping workflow works or has been tested.` |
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
| `docs/superpowers/specs/2026-09-22-studio-system-visual-design.md:117` | Retain the product rule: "No generic MIDI mapping is displayed as tested before user acceptance." Remove the obsolete workspace subject; add no criterion | `7. Devices shows only actual state; no generic MIDI mapping is displayed as tested before user acceptance.` |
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

## Mixed planning records (retained with dated removal notes)

All three contain substantial surviving Studio, slicing, recording, library, CI or human-validation context; none is solely NINA/OP-XY handoff. Retain the surviving history with dated removal notes beside removed-workspace instructions and backlog items (round-2 annotations supersede the original unchanged disposition):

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

## Edited tests: round-1 old/new side by side (superseded)

**Historical round-1 inventory, superseded by the cold-review repair old/new table and the round-2 table below.** Every changed block below compares `9845ef2` with the round-1 source, including setup, names and all removed assertions. `∅` means no replacement. Only removed Devices/gear subjects are deleted. Transfer replaces Devices for reload/history and appearance-keyboard preconditions; Overview replaces Devices in the transfer round trip, keeping its exact name/value checks. Secondary-shortcut position follows the surviving row, while its strict height bound remains 96px. General MIDI-input file-entry/settings specs are unchanged. Reviewer approval under Test integrity remains lead-owned.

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

## Cold-review repair — 2026-12-08

Assigned repair base: `e98e4c4`. Lead correction accepted: the original audit excluded verification history incorrectly. The supplementary audit below covers **all docs/**, every root `*.md`, `.planning/` (including dotfiles), src/, tests/, scripts/, .github/, CSS and root configs. Git tracked and unignored text files were enumerated; binaries are not consumers. Verification files are unchanged except the two deleted NINA docs, which N3 removes as NINA docs. Lead owns STATUS, cold review, integration and acceptance. The vault has no OP-PatchStudio project page; creating a page is outside this assigned file scope, so navigation updates remain lead-owned.

### Per-finding dispositions

| Finding | Disposition |
| --- | --- |
| B1 | Fixed: expanded audit below includes every matching file/line, verification history and root docs. Verification hits are historical evidence; removed wholesale by N4. README:113 NINA/Digitakt is a retained shared MIDI recording-route preset. No surviving user-facing instruction opens Devices or links a deleted Devices file. |
| SF1 | Fixed: case-insensitive `devices` and literal/escaped `studio\\?/devices` sweeps cover source, tests, scripts, CSS and configs. Retained MIDI/audio-input APIs and wording are classified below. Additional capture contention fixtures now use real competing owners. Legacy rejection/normalization tests and settled retained shared APIs remain intentional. |
| SF2 | Fixed: every deleted handoff, NINA acceptance and Devices source pointer in both resume files has an adjacent December 2026 removal note. JSON uses sibling fields and parses successfully. Historical assertions are preserved. |
| SF3 | Fixed: Task 5 restores the visual-QA deliverable, independent design critique, browserSession/routeLease guards and dirty-worktree isolation instruction from `9845ef2`. Only Devices-specific steps are omitted. |
| NICE1 | Fixed: the unchanged auto-multisampling :35 and redesign :16 rows now say Retain (NINA as routing example). |
| S1 | Fixed: automatic-sampling contention uses `stem-capture`; stem contention uses `autosampling`, exactly as declared in routeLease.ts. All other capture contention fixtures use those same real competing owners. Existing messages already name track capture / automatic sampling and are unchanged. |
| S2 | Fixed: supported `multisample` cookie is restored through the same resetModules + dynamic AppContext import path. |
| S3 | Fixed: real-browser case is in studio-design-contract.spec.ts, already in the functional workflow list. Direct legacy navigation normalizes to Overview; assigning the legacy hash from Transfer normalizes in place; Back deterministically returns to Transfer with heading and URL assertions. |
| N1 | Fixed: lazy-loading test opens Record OP-XY tracks, asserts its exact dialog and proves the StemRecordingModal chunk was requested. |
| N2 | Fixed: legacy normalization accepts exact, trailing-slash and query URLs (also slash plus query). Existing test is parameterized with identical heading, URL, history-length and tab assertions. |
| N5 | Fixed: restored explicit Overview heading assertion before leaving the route; moved the removed gear-strip luminance bound to the surviving OP-XY brand chassis, in studio-appearance.spec.ts after switching to OP-XY. Same weighted RGB formula and <0.15 threshold. |

### Retained owner-list items (no code change)

- `browserSession.ts` exports BrowserMidiSession but has no production importer after removal (source search excluding tests found only its own declarations). It is **retained and currently unused** by the settled GRAPH decision. `src/test/midi/browserSession.test.ts` covers same-ID port replacement (:239), cancellation on dispose while opens remain pending (:578), selection-change cancellation (:629), A→B→A retirement (:662), open-blocked abort (:786), paced abort (:829), queued abort (:867), pre-abort (:897), and already-dispatched bytes (:918). These tests remain unchanged and are included in the unit gate.
- `op-patchstudio.devices.setups.v1` localStorage data is inert; removed code no longer reads it. No migration, deletion or write was added.
- The `'devices'` RouteOwner member is retained and unused by production; routeLease.ts and its generic registry tests remain unchanged. BrowserMidiSession tests remain unchanged.

### Test integrity: old versus new

No test is removed/skipped, no assertion is weakened, and no wait, timeout or retry is added. Existing waits and policy remain unchanged. All new browser steps use existing locator actions and assertion auto-waiting.

| Location | Old | New |
| --- | --- | --- |
| AutoSamplingPanel busy test | acquire('virtual', 'devices'); current('virtual') **toBe('devices')** | acquire('virtual', 'stem-capture'); current('virtual') **toBe('stem-capture')** |
| AutoSamplingPanel teardown, error and unmount tests | competing acquire('virtual', 'devices'), same undefined/release/no-send assertions; post-close owner **toBe('devices')** | competing acquire('virtual', 'stem-capture'), same assertions; post-close owner **toBe('stem-capture')** |
| StemRecordingModal busy test | acquire('xy', 'devices'); current('xy') **toBe('devices')** | acquire('xy', 'autosampling'); current('xy') **toBe('autosampling')** |
| StemRecordingModal teardown, error and unmount tests | competing acquire('xy', 'devices'), same undefined/release/no-send assertions | competing acquire('xy', 'autosampling'), same assertions |
| Both capture suites | devicesSend **not.toHaveBeenCalled()** | competingSend **not.toHaveBeenCalled()**, identifier only |
| Busy messages | `/MIDI output is busy with track capture/i` and `/MIDI output is busy with automatic sampling/i` | Identical; now fixtures and labels describe the same real owner |
| StudioShell legacy reload | One exact legacy URL, heading present, hash Overview, history length unchanged, tab drum | All four assertions retained for each of exact, trailing-slash and query legacy URLs |
| legacyDevicesTab | Legacy cookie → drum | Retained unchanged; added supported cookie → multisample positive control |
| studio-shell lazy loading | No StemRecordingModal or SliceAudioModal chunk before opening | Retained unchanged; exact tracks dialog visible and StemRecordingModal chunk present after opening |
| studio-design-contract task flow | Final Overview click without assertion | Same click plus exact Overview heading visible |
| Removed gear luminance (pre-N3 `9845ef2`) | Weighted RGB of removed gear; **<0.15** | Same weighted RGB of surviving `.studio-shell-brand` under OP-XY; **<0.15** |
| Browser history | No real legacy-hash coverage | New direct navigation + hashchange + Back test; exact headings and URLs at each step |

Fail-first evidence: `/tmp/n3-review-unit-before.log` had **55 passed / 2 failed**, solely trailing-slash and query hashes remaining unnormalized. After the fix `/tmp/n3-review-unit-after.log` has **57 passed / 0 failed**. Focused production browser run `/tmp/n3-review-gates/focused.log`: **37 passed / 0 failed**. These focused runs precede the final gates below.

### Expanded docs/config consumer audit

Search terms: every removed source/test/doc basename (DevicesWorkspace, useDevicesWorkspace, ninaProfile, ccProfile, deviceSetup, devices-workspace, nina-devices, OPXY-HANDOFF), External gear, Open devices, case-insensitive `devices`, and `studio\\?/devices` (plain slash or escaped slash). README:113 was additionally inspected explicitly because NINA/Digitakt does not contain `devices`.

The following compact rows record **every matching line** in the supplementary pre-doc-repair snapshot; comma-separated numbers are individual hits, not ranges or omitted examples. Their shared action applies separately to each listed hit. N3-report self-hits are indexed against that snapshot to avoid recursive audit expansion. New text in this repair report is audit/repair evidence and is retained under the same action. Full matched text is recoverable from the assigned base and the repair diff; machine-readable snapshot: `/tmp/n3-review-audit-scope.json`.

| File | Every matched line | Action |
| --- | --- | --- |
| `.planning/.continue-here.md` | 100, 106, 119, 128, 140, 146, 231, 335 | Retain history; annotate each deleted pointer (SF2); generic audio/MIDI-device wording retained |
| `.planning/HANDOFF.json` | 45, 59, 60, 113, 150, 151, 188, 241, 561 | Retain history; annotate each deleted pointer (SF2); generic audio/MIDI-device wording retained |
| `.planning/NEW-CHAT-HANDOFF-2026-10-02.md` | 45 | Retain historical contract, report or backlog evidence; no active workspace entry point |
| `BUGS.md` | 5, 53, 60 | Retain generic physical/audio/MIDI-device wording; no Devices-workspace link or instruction |
| `README.md` | 32 | Retain generic physical/audio/MIDI-device wording; no Devices-workspace link or instruction |
| `docs/design-system/studio-launch-contract.md` | 25 | Retain intentional legacy fallback documentation |
| `docs/landing/GRAPH.md` | 27, 42, 64, 89 | Retain historical contract, report or backlog evidence; no active workspace entry point |
| `docs/landing/N1-report.md` | 484, 796, 823, 853, 990 | Retain historical contract, report or backlog evidence; no active workspace entry point |
| `docs/landing/N3-report.md` | 1, 11, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 206, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369, 370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386, 387, 388, 389, 390, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442, 443, 444, 445, 446, 447, 448, 449, 450, 451, 452, 453, 454, 455, 456, 457, 458, 459, 460, 461, 462, 463, 464, 465, 466, 467, 468, 469, 470, 471, 472, 473, 474, 475, 476, 477, 478, 479, 480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491, 492, 493, 494, 495, 496, 497, 498, 499, 500, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511, 512, 513, 514, 515, 516, 517, 518, 519, 520, 521, 522, 523, 524, 525, 526, 527, 528, 529, 530, 531, 532, 533, 534, 535, 536, 537, 538, 539, 540, 541, 542, 543, 544, 545, 546, 547, 548, 549, 550, 551, 552, 553, 554, 555, 556, 557, 558, 559, 560, 561, 562, 563, 564, 565, 566, 567, 568, 569, 570, 571, 572, 573, 574, 575, 576, 577, 578, 579, 580, 581, 582, 583, 584, 585, 586, 587, 588, 589, 590, 591, 592, 593, 594, 595, 596, 597, 598, 599, 600, 601, 602, 603, 604, 605, 606, 607, 608, 609, 610, 611, 612, 613, 614, 615, 616, 617, 618, 619, 620, 621, 622, 623, 624, 625, 626, 627, 628, 629, 630, 631, 632, 633, 634, 635, 636, 637, 638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649, 650, 651, 652, 653, 654, 655, 656, 657, 658, 659, 660, 661, 662, 663, 664, 665, 666, 667, 668, 669, 670, 671, 672, 673, 674, 675, 676, 677, 678, 679, 680, 681, 682, 683, 684, 685, 686, 687, 688, 689, 690, 691, 692, 693, 694, 695, 696, 697, 698, 699, 700, 701, 702, 703, 704, 705, 706, 707, 708, 709, 710, 711, 712, 713, 714, 715, 716, 717, 718, 719, 720, 721, 722, 724, 725, 726, 727, 728, 729, 730, 731, 732, 733, 734, 735, 736, 737, 738, 742, 743, 744, 745, 746, 752, 758, 766, 767, 768, 769, 770, 771, 772, 773, 774, 775, 776, 777, 778, 779, 780, 781, 782, 783, 784, 785, 786, 787, 791, 799, 800, 801, 802, 803, 804, 805, 806, 807, 808, 809, 810, 811, 812, 813, 814, 815, 816, 817, 818, 819, 820, 821, 822, 823, 824, 825, 826, 827, 828, 829, 830, 831, 832, 833, 834, 835, 836, 837, 838, 839, 840, 841, 842, 843, 844, 845, 846, 847, 848, 849, 850, 851, 852, 853, 854, 855, 856, 857, 858, 859, 860, 861, 862, 863, 864, 865, 866, 867, 868, 869, 870, 871, 872, 873, 875, 877, 881, 887, 893, 899, 900, 901, 902, 903, 905, 909, 915, 916, 917, 918, 919, 920, 926, 932, 939, 940, 947, 948, 949, 952, 954, 960, 961, 968, 969, 970, 971, 983, 984, 986, 994, 998, 1008, 1014, 1026, 1027, 1028, 1029, 1030, 1031, 1032, 1033, 1034, 1035, 1036, 1037, 1074, 1075, 1076, 1078, 1079, 1086 | Retain historical contract, report or backlog evidence; no active workspace entry point |
| `docs/landing/STATUS.md` | 109 | Retain historical contract, report or backlog evidence; no active workspace entry point |
| `docs/prototypes/studio-usability/index.html` | 214 | Retain generic physical/audio/MIDI-device wording; no Devices-workspace link or instruction |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md` | 7, 140 | Retain generic physical/audio/MIDI-device wording; no Devices-workspace link or instruction |
| `docs/superpowers/specs/2026-09-05-auto-multisampling-design.md` | 17, 21 | Retain generic physical/audio/MIDI-device wording; no Devices-workspace link or instruction |
| `docs/superpowers/specs/2026-09-22-studio-system-visual-design.md` | 116 | Retain generic physical/audio/MIDI-device wording; no Devices-workspace link or instruction |
| `docs/verification/auto-sampling-review.md` | 11 | historical evidence; removed wholesale by N4 |
| `docs/verification/auto-sampling.md` | 10, 23 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/README.md` | 13 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/directory-driver-before.log` | 380 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/directory-standard-check.log` | 277 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/evidence/directory-driver-wait-context.md` | 43, 461 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/evidence/firefox-decoding-pending-context.md` | 36 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/evidence/mobile-safari-single-timeout.md` | 32 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/final-chromium.log` | 183, 184, 194, 204, 214, 322, 495, 635, 641, 650, 892, 1170, 1173, 1295, 1299, 1552 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/final-standard.log` | 264 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/firefox-after.log` | 380 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/firefox-before.log` | 373 | historical evidence; removed wholesale by N4 |
| `docs/verification/ci-followthrough-2026-10-02/policy-standard-check.log` | 277 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/README.md` | 68 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/component-map.md` | 35, 51, 52, 90, 91, 92 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/control-inventory.md` | 10, 16, 35, 37, 45, 46, 47, 53, 79, 80, 99, 100, 101, 102, 103, 110, 114, 115, 117, 122, 123, 124, 126, 129, 136, 146, 152, 186, 189, 192, 198, 199, 200, 217, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 307, 309, 571, 584, 586, 588 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/evidence/firefox-autosave-error-context.md` | 46 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/evidence/hv005-genspark-initial-review.txt` | 25 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/evidence/hv005-review.diff` | 67, 88, 166, 181, 197, 207, 217, 263 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/evidence/hv007-opus-review.txt` | 7 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/fable-review.md` | 45, 49, 60 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/function-coverage.json` | 3387, 3395, 3403, 3411, 3414, 3419, 3427, 3435, 3443, 3451, 3459, 3467, 3475, 3483, 3491, 3499, 3507, 3515, 7435, 7443, 7451, 7454, 7459, 7467, 7475, 7483, 7491, 7499, 7507, 7515, 7523, 7531, 7539, 7547, 7555, 7563, 7571, 7579, 7587, 7595, 7603, 7611, 7619, 7627, 7635, 7643, 7651, 7659, 7667, 7675, 7683, 7691, 7699, 7707, 7715, 7723, 7731, 7739, 7747, 7755, 7763, 7771, 7779, 7787, 7795, 7803, 7811, 7814, 7819, 7827, 7835, 7843, 7851, 7859, 7867, 7875, 7883, 7891, 7899, 7907, 7915, 7923, 7931, 7939, 7947, 7955, 7963, 7971, 7979, 7987, 7995, 8003, 8011, 8019, 8027, 8035, 8043, 8051, 8059, 8067, 8075, 8083, 8091, 8099, 8107, 8115, 8123, 8131, 8139, 8147, 8155, 8163, 8171, 8179, 8187, 8195, 8203, 8211, 8219, 8227, 8235, 8243, 8251, 8259, 8267, 17531, 17539, 17547, 17555, 17563, 17571, 17579, 17587, 17595, 17603, 17611, 17619, 17627, 17635, 17643, 17651, 17659, 17667, 17675, 17683, 17691, 17699, 17707, 17715, 17723, 17731, 17739, 17747, 17755, 17763, 17771, 17779, 17787, 17795, 17803 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/function-coverage.md` | 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442, 443, 444, 445, 446, 447, 448, 938, 939, 940, 941, 942, 943, 944, 945, 946, 947, 948, 949, 950, 951, 952, 953, 954, 955, 956, 957, 958, 959, 960, 961, 962, 963, 964, 965, 966, 967, 968, 969, 970, 971, 972, 973, 974, 975, 976, 977, 978, 979, 980, 981, 982, 983, 984, 985, 986, 987, 988, 989, 990, 991, 992, 993, 994, 995, 996, 997, 998, 999, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014, 1015, 1016, 1017, 1018, 1019, 1020, 1021, 1022, 1023, 1024, 1025, 1026, 1027, 1028, 1029, 1030, 1031, 1032, 1033, 1034, 1035, 1036, 1037, 1038, 1039, 1040, 1041, 1042, 2200, 2201, 2202, 2203, 2204, 2205, 2206, 2207, 2208, 2209, 2210, 2211, 2212, 2213, 2214, 2215, 2216, 2217, 2218, 2219, 2220, 2221, 2222, 2223, 2224, 2225, 2226, 2227, 2228, 2229, 2230, 2231, 2232, 2233, 2234 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/function-gap-triage.md` | 11 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/human-issues.md` | 51 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/human-test-checklist.md` | 7, 14 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/remediation-source-manifest.json` | 25, 39 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/source-inventory.json` | 623, 833, 843, 1481, 2368, 2378, 8682, 9352, 9392, 9468, 9478, 10322, 10332, 10402, 10412, 12538, 12548, 12594, 12604, 12614, 12624, 12648, 12658, 12998, 13008, 13078, 13088, 13172, 13182, 13300, 13310, 13320, 13330, 13604, 13842, 13882, 21245, 21255, 22125, 22135, 22145, 22155, 22597, 22607, 23571, 23581, 23591, 23601, 25987, 27109, 27149, 27430, 27431, 27442, 27460, 27478, 27496, 27536, 27537, 27550, 27559, 27577, 27595, 27675, 27676, 27687, 27705, 27723, 27741, 27781, 27782, 27786, 27795, 27804, 27813, 27822, 28564, 29658, 29698, 34892, 35692, 35702, 35935, 36722, 36732, 37839, 37849, 38206, 38216, 38226, 38236, 40310, 40320, 41284, 41294, 41304, 41314, 41558, 42058, 42068, 42323, 44167, 44217, 45275, 45285, 48125, 48135, 48205, 48215, 49173, 49183, 49193, 50985, 50995, 51005, 51015, 51025, 54141, 54151, 54161, 54171, 54181, 54431, 54441, 54451, 54461, 54471, 56083, 56093, 56441, 56451, 56521, 56531, 57325, 57335, 57345, 57775, 57785, 57795, 57805, 57815, 57825, 61893, 63807, 63817, 67330, 70463, 70852, 71542, 71552, 71642, 71652, 73536, 73543, 73632, 73633, 73642, 73643, 73652, 73653, 73662, 73663, 73712, 73713, 73722, 73723, 73752, 73753, 73762, 73763, 73792, 73841, 73842, 73851, 73852, 73881, 73882, 73891, 73892, 73921, 73930, 74869, 74879, 76860, 76870, 76940, 76950, 86314, 86321, 86374, 86405, 86414, 86437, 86446, 86455, 86464, 86487, 86496, 86505, 86514, 90873, 91995, 92035, 94375, 94376, 94387, 94396, 94405, 94414, 94423, 94432, 94441, 94450, 94459, 94468, 94477, 94486, 94495, 94504, 94513, 94522, 94531, 94540, 94549, 94558, 94567, 94576, 94585, 94594, 94603, 94612, 94613, 94622, 94623, 94632, 94633, 94642, 94643, 94652, 94653, 94662, 94663, 94672, 94673, 94682, 94683, 94692, 94701, 94710, 94719, 94728, 94737, 94746, 94755, 94764, 94773, 94782, 94791, 94800, 94809, 94818, 94827, 94836, 94845, 94854, 94863, 94872, 94881, 94890, 94899, 94908, 94917, 94918, 94927, 94928, 94937, 94938, 94947, 94948, 94957, 94966, 94975, 94984, 94993, 95002, 95011, 95020, 95029, 95038, 95047, 95056, 95065, 95074, 95083, 95092, 95101, 95110, 95119, 95128, 95137, 95146, 95155, 95164, 95173, 95182, 95191, 95200, 95209, 95218, 95227, 95236, 95245, 95254, 95263, 95272, 95281, 95290, 95299, 95308, 95317, 95326, 95335, 95344, 95353, 95362, 95371, 95380, 95389, 95398, 95409, 95410, 95421, 95430, 95439, 95448, 95457, 95466, 95475, 95484, 95493, 95502, 95511, 95520, 95529, 95538, 95547, 95556, 95567, 95568, 95579, 95588, 95597, 95606, 95617, 95618, 95629, 95638, 95647, 95656, 95665, 95674, 95683, 95692, 95701, 95710, 95719, 95728, 95737, 95746, 95755, 95764, 95773, 95782, 95791, 95800, 95809, 95818, 95827, 95836, 95845, 95854, 95855, 95864, 95865, 95874, 95875, 95884, 95885, 95894, 95903, 95912, 95921, 95930, 95939, 95948, 95957, 95966, 95975, 95984, 95993, 96002, 96011, 96020, 96029, 96038, 96047, 96056, 96065, 96074, 96083, 96092, 96101, 96110, 96119, 96120, 96129, 96130, 96139, 96148, 96157, 96166, 96175, 96184, 96193, 96202, 96211, 96220, 96229, 96238, 96247, 96256, 96265, 96274, 96283, 96292, 96301, 96310, 96319, 96328, 96337, 96346, 96355, 96364, 96373, 96382, 96391, 96400, 96409, 96418, 96427, 96436, 96445, 96454, 96463, 96472, 96481, 96490, 96499, 96508, 96517, 96526, 96535, 96544, 96553, 96562, 96571, 96580, 96591, 96592, 96603, 96612, 96621, 96630, 96641, 96642, 96653, 96662, 96671, 96680, 96689, 96698, 96707, 96716, 96725, 96734, 96743, 96752, 96761, 96770, 96779, 96788, 96797, 96806, 96815, 96824, 96833, 96842, 96851, 96860, 96861, 96870, 96871, 96880, 96881, 96890, 96891, 96900, 96909, 96918, 96927, 96936, 96945, 96954, 96963, 96972, 96981, 96990, 96999, 97008, 97017, 97026, 97035, 97044, 97053, 97062, 97071, 97080, 97089, 97098, 97107, 97108, 97117, 97118, 97127, 97136, 97145, 97154, 97163, 97172, 97181, 97190, 97199, 97208, 97217, 97226, 97235, 97244, 97253, 97262, 97271, 97280, 97289, 97298, 97307, 97316, 97325, 97334, 97343, 97352, 97361, 97370, 97379, 97388, 97397, 97406, 97415, 97424, 97433, 97442, 97451, 97460, 97469, 97478, 97487, 97496, 97505, 97514, 97523, 97532, 97543, 97544, 97555, 97564, 97573, 97582, 97591, 97600, 97609, 97618, 97627, 97636, 97645, 97654, 97663, 97672, 97681, 97690, 97699, 97708, 97717, 97726, 97735, 97744, 97753, 97754, 97763, 97764, 97773, 97774, 97783, 97784, 97793, 97794, 97803, 97804, 97813, 97814, 97823, 97824, 97833, 97842, 97851, 97860, 97869, 97878, 97887, 97896, 97905, 97914, 97923, 97932, 97941, 97950, 97959, 97968, 97977, 97986, 97995, 98004, 98013, 98022, 98031, 98032, 98041, 98042, 98051, 98052, 98061, 98062, 98071, 98080, 98089, 98098, 98107, 98116, 98125, 98134, 98143, 98152, 98161, 98170, 98179, 98188, 98197, 98206, 98215, 98224, 98233, 98242, 98251, 98260, 98269, 98278, 98287, 98296, 98305, 98314, 98323, 98332, 98341, 98350, 98359, 98368, 98377, 98386, 98395, 98404, 98413, 98422, 98431, 98440, 98449, 98458, 98469, 98470, 98481, 98490, 98499, 98508, 98517, 98526, 98535, 98544, 98555, 98556, 98567, 98576, 98585, 98594, 98603, 98612, 98621, 98630, 98641, 98642, 98653, 98662, 98671, 98680, 98689, 98698, 98707, 98716, 98727, 98728, 98739, 98748, 98757, 98766, 98775, 98784, 98793, 98802, 98813, 98814, 98825, 98834, 98843, 98852, 98853, 98862, 98863, 98872, 98873, 98882, 98883, 98892, 98901, 98910, 98919, 98920, 98929, 98930, 98939, 98948, 98957, 98966, 98975, 98984, 98995, 98996, 99007, 99016, 99025, 99026, 99035, 99036, 99045, 99046, 99055, 99056, 99065, 99066, 99075, 99076, 99085, 99086, 99095, 99096, 99105, 99114, 99123, 99124, 99133, 99134, 99143, 99144, 99153, 99154, 99163, 99172, 99181, 99190, 99201, 99202, 99213, 99222, 99231, 99240, 99249, 99258, 99267, 99276, 99285, 99294, 99303, 99312, 99321, 99322, 99331, 99332, 99341, 99342, 99351, 99352, 99361, 99362, 99371, 99372, 99381, 99382, 99391, 99392, 99401, 99410, 99419, 99428, 99437, 99446, 99455, 99464, 99473, 99482, 99491, 99500, 99509, 99510, 99519, 99520, 99529, 99530, 99539, 99540, 99549, 99558, 99567, 99576, 99585, 99594, 99603, 99612, 99621, 99630, 99639, 99648, 99657, 99666, 99675, 99684, 99693, 99702, 99711, 99720, 99729, 99738, 99747, 99756, 99767, 99768, 99779, 99788, 99797, 99806, 99815, 99824, 99833, 99842, 99851, 99860, 99869, 99878, 99887, 99896, 99905, 99914, 99923, 99932, 99941, 99950, 99959, 99968, 99977, 99986, 99995, 100004, 100013, 100022, 100031, 100040, 100049, 100058, 100069, 100070, 100081, 100082, 100091, 100092, 100101, 100102, 100111, 100112, 100121, 100122, 100131, 100132, 100141, 100142, 100151, 100152, 100161, 100162, 100171, 100172, 100181, 100182, 100191, 100192, 100203, 100204, 100215, 100224, 100233, 100242, 100251, 100252, 100261, 100262, 100271, 100272, 100281, 100282, 100291, 100300, 100309, 100318, 100327, 100328, 100337, 100338, 100347, 100356, 100365, 100374, 100383, 100392, 100401, 100410, 100421, 100422, 100433, 100442, 100451, 100460, 100469, 100478, 100487, 100496, 100505, 100514, 100523, 100532, 100541, 100550, 100559, 100568, 100577, 100586, 100595, 100604, 100613, 100622, 100631, 100640, 100649, 100658, 100667, 100676, 100685, 100694, 100703, 100712, 100723, 100724, 100735, 100744, 100753, 100762, 100763, 100772, 100773, 100782, 100783, 100792, 100793, 100802, 100803, 100812, 100813, 100822, 100823, 100832, 100833, 100842, 100851, 100860, 100869, 100870, 100879, 100880, 100889, 100890, 100899, 100900, 100909, 100918, 100927, 100936, 100945, 100954, 100965, 100966, 100977, 100986, 100995, 101004, 101013, 101022, 101031, 101040, 101041, 101050, 101051, 101060, 101061, 101070, 101071, 101080, 101081, 101090, 101091, 101100, 101101, 101110, 101111, 101120, 101129, 101138, 101147, 101156, 101165, 101174, 101183, 101184, 101193, 101194, 101203, 101204, 101213, 101214, 101223, 101232, 101241, 101250, 101259, 101268, 101277, 101286, 101295, 101304, 101313, 101322, 101331, 101340, 101351, 101352, 101363, 101372, 101373, 101382, 101383, 101392, 101393, 101402, 101403, 101412, 101413, 101422, 101423, 101432, 101433, 101442, 101443, 101452, 101461, 101462, 101471, 101472, 101481, 101482, 101491, 101492, 101501, 101510, 101521, 101522, 101533, 101542, 101543, 101552, 101553, 101562, 101563, 101572, 101573, 101582, 101583, 101592, 101593, 101602, 101603, 101612, 101613, 101622, 101631, 101632, 101641, 101642, 101651, 101652, 101661, 101662, 101671, 101680, 101691, 101692, 101703, 101712, 101713, 101722, 101723, 101732, 101733, 101742, 101743, 101752, 101753, 101762, 101763, 101772, 101773, 101782, 101783, 101792, 101801, 101802, 101811, 101812, 101821, 101822, 101831, 101832, 101841, 101850, 101861, 101862, 101873, 101874, 101883, 101884, 101893, 101894, 101903, 101904, 101913, 101914, 101923, 101924, 101933, 101934, 101943, 101944, 101953, 101954, 101963, 101964, 101973, 101974, 101983, 101984, 101995, 101996, 102007, 102016, 102025, 102034, 102043, 102044, 102053, 102054, 102063, 102064, 102073, 102074, 102083, 102084, 102093, 102094, 102103, 102104, 102113, 102114, 102123, 102132, 102141, 102150, 102159, 102160, 102169, 102170, 102179, 102180, 102189, 102190, 102199, 102208, 102217, 102226, 102235, 102244, 102253, 102262, 102273, 102274, 102285, 102294, 102303, 102312, 102323, 102324, 102335, 102344, 102353, 102362, 102373, 102374, 102385, 102394, 102403, 102412, 102421, 102430, 102439, 102448, 102457, 102466, 102475, 102484, 102493, 102502, 102511, 102520, 102531, 102532, 102543, 102552, 102561, 102570, 102579, 102588, 102597, 102606, 102615, 102624, 102633, 102642, 102651, 102660, 102669, 102678, 102689, 102690, 102701, 102710, 102719, 102728, 115833, 116056, 116057, 162588, 162598, 162635, 162645, 162655, 162665, 166507, 167569, 167609, 167931, 168114, 168115, 170842, 170846, 170850, 170854, 170855, 170858, 170862, 170866, 170870, 170874, 170878, 170882, 170886, 170890, 170894, 170898, 170902, 170906, 172990, 172994, 172998, 172999, 173002, 173006, 173010, 173014, 173018, 173022, 173026, 173030, 173034, 173038, 173042, 173046, 173050, 173054, 173058, 173062, 173066, 173070, 173074, 173078, 173082, 173086, 173090, 173094, 173098, 173102, 173106, 173110, 173114, 173118, 173122, 173126, 173130, 173134, 173138, 173142, 173146, 173150, 173154, 173158, 173162, 173166, 173170, 173174, 173178, 173182, 173183, 173186, 173190, 173194, 173198, 173202, 173206, 173210, 173214, 173218, 173222, 173226, 173230, 173234, 173238, 173242, 173246, 173250, 173254, 173258, 173262, 173266, 173270, 173274, 173278, 173282, 173286, 173290, 173294, 173298, 173302, 173306, 173310, 173314, 173318, 173322, 173326, 173330, 173334, 173338, 173342, 173346, 173350, 173354, 173358, 173362, 173366, 173370, 173374, 173378, 173382, 173386, 173390, 173394, 173398, 173402, 173406, 173410, 178402, 178406, 178410, 178414, 178418, 178422, 178426, 178430, 178434, 178438, 178442, 178446, 178450, 178454, 178458, 178462, 178466, 178470, 178474, 178478, 178482, 178486, 178490, 178494, 178498, 178502, 178506, 178510, 178514, 178518, 178522, 178526, 178530, 178534 | historical evidence; removed wholesale by N4 |
| `docs/verification/functional-audit-2026-09-27/verification-commands.md` | 3 | historical evidence; removed wholesale by N4 |
| `docs/verification/improvement-assessment-2026-09-05.md` | 31, 51, 71, 79 | historical evidence; removed wholesale by N4 |
| `docs/verification/library-collections-20260918-evidence/VALIDATION-PROVENANCE.json` | 213, 977 | historical evidence; removed wholesale by N4 |
| `docs/verification/library-workflow-20260918-evidence/VALIDATION-PROVENANCE.json` | 213, 965 | historical evidence; removed wholesale by N4 |
| `docs/verification/multisample-stage2-genspark/design-risk-args.json` | 1 | historical evidence; removed wholesale by N4 |
| `docs/verification/multisample-stage2-genspark/design-risk-brief.md` | 19, 35, 43, 57, 97, 111, 122, 123, 124, 132, 143, 148, 168, 175 | historical evidence; removed wholesale by N4 |
| `docs/verification/multisample-stage2-genspark/design-risk-result.json` | 1 | historical evidence; removed wholesale by N4 |
| `docs/verification/multisample-stage2-genspark/validation-provenance.json` | 213, 985 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/README.md` | 5, 13 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/README.md` | 11, 19, 44 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/browser-skips.json` | 12, 17, 23, 29, 42 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-complete-production.log` | 20, 27, 151, 152, 193, 201, 321, 322, 366, 373, 497, 498, 539, 544, 669, 670, 713, 717, 842, 844 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-final-check-3.log` | 255 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-review.diff` | 100, 101, 120, 204, 236, 335, 336, 347, 404, 499, 500, 506, 507, 508, 509 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-sol-final-review.txt` | 23 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-sol-review.txt` | 11, 20, 26, 38, 54, 62, 68, 69, 72, 79, 106 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-source-manifest.json` | 8, 23 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-verified-fake-recording.log` | 8 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/review.diff` | 40, 41, 99, 146, 147, 152, 153, 156, 164, 166, 178, 212, 320, 321, 337, 387, 388 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-desktop-dark-916be-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-desktop-dark-empty-drum-workbench-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-desktop-dark-launch-chromium/error-context.md` | 53, 117, 119, 127 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-desktop-ligh-98195-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-desktop-light-empty-drum-workbench-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-desktop-light-launch-chromium/error-context.md` | 53, 117, 119, 127 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-narrow-dark--f57ad-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-narrow-dark-empty-drum-workbench-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-narrow-dark-launch-chromium/error-context.md` | 51, 114, 116, 124 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-narrow-light-4954f-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-narrow-light-empty-drum-workbench-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-current/studio-visual-narrow-light-launch-chromium/error-context.md` | 51, 114, 116, 124 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-desktop-dark-916be-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-desktop-dark-empty-drum-workbench-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-desktop-dark-launch-chromium/error-context.md` | 53, 117, 119, 127 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-desktop-ligh-98195-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-desktop-light-empty-drum-workbench-chromium/error-context.md` | 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-desktop-light-launch-chromium/error-context.md` | 53, 117, 119, 127 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-narrow-dark--f57ad-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-narrow-dark-empty-drum-workbench-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-narrow-dark-launch-chromium/error-context.md` | 51, 114, 116, 124 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-narrow-light-4954f-ch-with-the-Studio-Seed-kit-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-narrow-light-empty-drum-workbench-chromium/error-context.md` | 52 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/followthrough/visual-final/studio-visual-narrow-light-launch-chromium/error-context.md` | 51, 114, 116, 124 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/genspark-fable-functional-review.txt` | 20, 84, 90 | historical evidence; removed wholesale by N4 |
| `docs/verification/proactive-review-2026-10-02/genspark-sol-ux-review.txt` | 21, 40, 51, 57, 60, 61, 65, 69, 76, 78, 120, 124, 133, 137, 150, 154, 158, 177, 183 | historical evidence; removed wholesale by N4 |
| `docs/verification/recording-architecture.md` | 84, 86 | historical evidence; removed wholesale by N4 |
| `docs/verification/sampling-workflow-20260918-evidence/VALIDATION-PROVENANCE.json` | 649, 714 | historical evidence; removed wholesale by N4 |
| `docs/verification/sampling-workflow-20260918-evidence/temporary-synthetic-browser-harness.ts.txt` | 8, 17 | historical evidence; removed wholesale by N4 |
| `docs/verification/studio-restoration-2026-09-27.md` | 36, 102, 116, 136, 145, 284 | historical evidence; removed wholesale by N4 |
| `docs/verification/studio-shell-stage1-evidence/validation-provenance.json` | 213, 981 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-10-final-evidence/correction.diff` | 311, 323, 324, 325, 326, 327 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-10-review-change-index.json` | 227, 1157 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-10-review-package.diff` | 68, 140, 206, 578, 613, 623, 629, 1677, 1748, 1750, 1753, 1768, 2486, 3541, 3542, 3547, 3548, 3559, 3576, 3590, 3611, 4136, 4150, 4159, 4160, 4161, 4169, 4181, 4200, 4233, 4251, 4252, 4255, 4259, 4260, 4267, 4272, 4273, 4275, 4284, 4288, 4348, 4652, 4653, 4655, 6244, 7814, 7815, 7816, 8578, 8698, 8721, 8724, 8729, 8732, 8736, 13114, 13127, 13130, 13131, 13132, 13637, 13660, 13663, 13668, 13671, 13675, 13706, 13708, 15396, 15413, 15415, 15417, 15418, 15419, 15435, 15447, 15469, 15470, 15471, 15472, 15473, 15474, 15475, 15480, 15483, 15484, 15485, 15488, 15499, 15517, 15528, 16061, 16068, 16081, 16089, 16098, 16107, 16121, 16132, 16152, 16159, 16173, 16185, 16193, 16205, 16213, 16222, 16231, 16240, 16249, 16261, 16272, 16283, 16291, 16719, 16727, 18542, 18662, 18664, 19170, 19173, 19380, 19420, 33937, 33938, 33939, 33941, 33959, 33978, 33984, 33996, 33997, 33998, 34005, 34051, 34052, 34057 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-2-report.md` | 57 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-3-review-package.txt` | 460 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-3-round1-review-package.txt` | 452, 1718, 3769, 3827, 3837, 3839, 3840, 3841, 4089, 4411, 4427, 4432, 4437, 4442, 4446, 4479, 4481, 4804, 4806, 5287 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-4-review-package.txt` | 833 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-browser-checklist.md` | 9 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-integration-checklist.md` | 89 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-report.md` | 34, 58 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-review-package.txt` | 374, 427, 429, 432, 444, 583, 595, 600, 601, 602, 609, 618, 636, 669, 687, 688, 691, 695, 696, 703, 708, 709, 711, 720, 724, 784, 1088, 1089, 1091, 1889, 1896, 1910, 1930, 1944, 1956, 1964, 1976, 1985, 1997, 2008, 2019, 2027, 2074, 2127, 2129 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-round1-report.md` | 18, 20 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-round1-rereview.md` | 68 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-round1-review-package.txt` | 62, 65, 80, 235, 250, 260, 261, 262, 263, 274, 286, 310, 377, 385, 394, 414, 421, 431, 439, 448, 457, 466, 511, 605, 607, 701, 702, 703, 705, 723, 742, 749, 751, 766, 768, 769, 770, 777, 836, 842, 843 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-6-round2-review-package.txt` | 70, 79, 80, 81, 89, 105, 128, 137, 146, 205, 272, 274 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-7-review-package.txt` | 528, 546, 551, 556, 561, 565, 604, 605 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-8-review-package.txt` | 13, 872, 873, 880, 1091, 1092, 1798, 1799, 2210, 2231, 2234, 2239, 2242, 2246, 3817, 3838, 3841, 3846, 3849, 3853 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-9-final-evidence/offline-proof.mjs` | 25, 26, 28, 54 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-9-report.md` | 119 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-9-review-change-index.json` | 117 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-9-review-package.diff` | 56, 126, 192, 842, 1573, 1574, 1579, 1580, 1591, 1604, 1625, 2437, 2438, 3379, 3381, 3383, 3384, 3385, 3392, 3404, 3413, 3414, 3415, 3416, 3417, 3418, 3419, 3424, 3427, 3428, 3429, 3432, 3443, 3461, 3472, 3545, 4552, 4555, 4762 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-9-round1-review-package.diff` | 42, 90, 97, 591, 903, 919, 949, 1041, 1047, 1051 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-9-round2-review-package.diff` | 180, 245, 746, 755, 765, 780 | historical evidence; removed wholesale by N4 |
| `docs/verification/task-9-round3-review.md` | 34 | historical evidence; removed wholesale by N4 |
| `docs/verification/unattended-completion.md` | 19 | historical evidence; removed wholesale by N4 |
| `docs/verification/upgrade-progress.md` | 60 | historical evidence; removed wholesale by N4 |
| `docs/verification/upstream-open-issues-20260905.json` | 1419, 1497, 1575, 1731, 2043 | historical evidence; removed wholesale by N4 |
| `docs/verification/workspace-design.md` | 66 | historical evidence; removed wholesale by N4 |
| `README.md` | 113 (explicit NINA check) | Retain NINA/Digitakt shared recording-route preset; no Devices workspace pointer |

### Final source/test/CSS/config sweep

Final snapshot `/tmp/n3-review-audit-final.json` was captured after the code/test and resume-note repairs, before appending this audit. All source/test/script/workflow/CSS/config hits are listed below. Filtering is classification, not exclusion from the raw sweep: mediaDevices, enumerateDevices, audioDevices and generic MIDI/audio input-device wording remain. Playwright `devices` is its browser-profile API. No removed-module import or active workspace consumer survives. The literal/escaped route hits are the normalizer and regression tests only.

| File | Every matched line | Action |
| --- | --- | --- |
| `playwright.config.ts` | 1, 22, 27, 32, 38, 42 | Retain Playwright browser-profile devices API |
| `playwright.dev-origin.config.ts` | 1, 14 | Retain Playwright browser-profile devices API |
| `playwright.drum-design.config.ts` | 1, 10 | Retain Playwright browser-profile devices API |
| `playwright.exhaustive.config.ts` | 1, 14 | Retain Playwright browser-profile devices API |
| `playwright.final-gaps.config.ts` | 1, 14 | Retain Playwright browser-profile devices API |
| `playwright.recording-device.config.ts` | 1, 11, 17 | Retain Playwright browser-profile devices API |
| `playwright.remaining.config.ts` | 1, 15 | Retain Playwright browser-profile devices API |
| `playwright.stem-recording.config.ts` | 1, 5, 7 | Retain Playwright browser-profile devices API |
| `playwright.storage-integration.config.ts` | 1, 14, 15, 16, 17, 18 | Retain Playwright browser-profile devices API |
| `playwright.visual.config.ts` | 1, 19, 21 | Retain Playwright browser-profile devices API |
| `src/audio/recording/captureSession.ts` | 43, 144, 146, 149, 171 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/audio/recording/stemBrowser.ts` | 21, 38, 39, 41 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/components/common/AutoSamplingPanel.tsx` | 24, 208, 305, 306, 312, 662, 723 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/components/common/MidiDeviceSelector.tsx` | 2, 50, 57, 62, 63, 75, 77, 81, 82, 88, 89, 149, 194, 255, 278, 280, 282, 311, 320, 331, 332, 344, 350, 351, 363 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/components/common/RecordingModal.tsx` | 96, 158, 253, 254, 257, 267, 271, 278, 320, 391, 457, 641, 813, 1012 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/components/common/StemRecordingModal.tsx` | 267, 272, 311, 417, 948 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/components/common/StudioShell.tsx` | 50, 51, 431, 436 | Retain intentional legacy-route normalizer |
| `src/components/drum/DrumKeyboard.tsx` | 195, 196, 199, 393, 402 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/components/drum/DrumKeyboardContainer.tsx` | 6, 62, 65, 69, 77, 362, 410, 411 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/components/multisample/VirtualMidiKeyboard.tsx` | 4, 80, 118, 122, 130, 132, 133, 136, 405, 1021, 1065 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/hooks/useWebMidi.ts` | 12, 20, 38, 43, 46, 47, 62, 68, 77, 83, 111, 115, 124, 128, 129, 131, 132, 133, 137, 147, 148, 149, 151, 167, 176, 192, 201, 210, 226, 338, 339, 341, 342, 349 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/midi/routeLease.ts` | 1 | Retain settled shared RouteOwner compatibility member; unused in production |
| `src/test/audio/recording/captureSession.test.ts` | 69, 71, 72, 109, 111, 112, 136, 138, 139, 155, 157, 158, 175, 179, 180, 197, 199, 200, 223, 225, 226, 248, 250, 251, 275, 277, 278, 304, 306, 307, 350, 352, 353, 387, 425, 427, 428, 479, 481, 482, 502, 504, 505, 532, 534, 535, 570, 572, 573, 594, 596, 597, 635, 637, 638, 662, 664, 665, 704, 706, 707, 744, 746, 747, 784, 786, 787, 820, 822, 823, 860, 862, 863, 903, 905, 906, 939, 941, 942, 958, 960, 961 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/AutoSamplingPanel.test.tsx` | 512, 702, 759, 805 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/DrumKeyboard.test.tsx` | 15, 26, 141, 142 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/MidiDeviceSelector.test.tsx` | 3, 9, 16, 32, 41, 43, 45, 46, 53, 54, 58 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/RecordingModal.test.tsx` | 499, 501, 1336, 1350, 1352, 1357 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/StemRecordingModal.test.tsx` | 16, 48, 51, 134, 186, 225, 266, 310, 390 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/StudioShell.test.tsx` | 43, 113, 125, 142, 146 | Retain removal/legacy-fallback regression assertions; no workspace consumer |
| `src/test/components/UXEditing.test.tsx` | 35, 39 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/UXRecording.test.tsx` | 326, 328, 432, 437, 448 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/components/VirtualMidiKeyboardShortcuts.test.tsx` | 9, 11, 129, 136 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/test/context/legacyDevicesTab.test.ts` | 9, 10 | Retain removal/legacy-fallback regression assertions; no workspace consumer |
| `src/test/midi/browserSession.test.ts` | 12 | Retain unchanged shared-session lifecycle tests |
| `src/test/midi/routeLease.test.ts` | 7, 9, 20 | Retain unchanged generic registry owner tests |
| `src/test/setup.ts` | 191, 192 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `src/utils/audio.ts` | 738 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/auto-sampling.spec.ts` | 28, 82, 83 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/exhaustive-surfaces.spec.ts` | 87, 88 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/file-entry-audit.spec.ts` | 334 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/final-coverage-gaps.spec.ts` | 43, 44 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/guided-missing-notes.spec.ts` | 4, 103, 104 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/guided-multisample-flow.spec.ts` | 4, 77, 78 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/recording-fake-device.spec.ts` | 17, 19, 23, 29, 36 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/recording.spec.ts` | 24, 80, 93, 133, 148, 155, 179 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/recordingFakeDeviceSetup.ts` | 4 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/remaining-surfaces.spec.ts` | 74, 75 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/settings-control-audit.spec.ts` | 5 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/stem-recording-device.spec.ts` | 20, 21 | Retain generic audio/MIDI-input device API, fixture or user wording (including mediaDevices/enumerateDevices/audioDevices) |
| `tests/e2e/studio-design-contract.spec.ts` | 511, 512, 523 | Retain removal/legacy-fallback regression assertions; no workspace consumer |

Final sweep has **zero hits** in scripts/, .github/ and CSS. No active Devices consumer remains; only the explicitly retained APIs, owner type and fallback coverage above.

### Cold-review repair final gates (supersede prior gate totals)

Final product/test commit: `e8e10acf41b656b5a33056cb5f2f5b9ead40dc70`. Docs/audit commit: `f5f3bbe` (same product/test source). Fresh `npm run check` on this final source passed typecheck, lint, **123 files / 1,283 unit tests**, production build and PWA verification (89 precache URLs). `npm run format:check` passed. Evidence: `/tmp/n3-review-gates/check.log`, `/tmp/n3-review-gates/format.log`. Full browser gates began after the fresh build and both repair commits; this final report-only closeout does not change the tested source.

| Gate | Passed | Failed | Flaky | Existing skips | Exit |
| --- | --- | --- | --- | --- | --- |
| Full production Chromium | 279 | 0 | 0 | 6 | 0 |
| Functional firefox | 90 | 0 | 0 | 1 | 0 |
| Functional webkit | 91 | 0 | 0 | 0 | 0 |
| Functional Mobile Chrome | 84 | 0 | 0 | 7 | 0 |
| Functional Mobile Safari | 84 | 0 | 0 | 7 | 0 |
| CI=1 visual | 12 | 0 | 0 | 0 | 0 |

Commands and exact environment/argv: `/tmp/n3-review-gates/results.json`. Browser output: `chromium.log/json`, `functional.log/json`, `visual.log/json` in the same directory; per-project counts: `totals.json`. The 22 functional spec paths were extracted verbatim from `.github/workflows/quality.yml` and recorded in `functional-specs.json`. Production Chromium and functional runs use `PLAYWRIGHT_PRODUCTION=1`, `--workers=1`, and list/JSON reporters; the functional command names all four required projects. Visual uses `CI=1` and the existing visual config (`updateSnapshots: none`, retries 0). **Zero retry attempts** occurred across all three JSON reports; every test result is its initial attempt. No snapshot was updated.

Final boundaries: source/test/docs changes are limited to the assigned files. No push, STATUS/workflow/snapshot edit, other-model CLI, hardware operation or new delegate occurred. Verification files are unchanged except the two deleted NINA docs, which N3 removes as NINA docs. The five test-regenerated tracked output/playwright images were restored to their original HEAD bytes; the pre-existing untracked `output/playwright/opxy-light-20260930/` directory remains. routeLease.ts, browserSession.ts and their tests are unchanged. All requested findings are fixed; owner-list retained items are recorded above. Lead owns cold SPEC/STANDARDS re-review of these commits, assertion-change approval and integration. This implementation delivery does not claim final N3/harness acceptance.

Repair commits: `e8e10acf41b656b5a33056cb5f2f5b9ead40dc70` (route/test fixes), `f5f3bbe` (expanded audit, resume annotations and historical-plan restoration). Gate closeout is a separate report-only commit.


## Round-2 cold-review repairs — 2026-12-08

Assigned base `e6ad3a3dd0f8fb604ba1f0f58f714549a03eb082`. This section supersedes earlier final-state assertions and tables where they differ. The lead owns STATUS, cold re-review, assertion approval and integration. No new delegate or other-model CLI is used by this implementation worker. Vault Home/Agent guide were read; there is no OP-PatchStudio project page, and vault creation remains outside this assigned scope.

### Per-finding dispositions

| Axis / finding | Disposition |
| --- | --- |
| SPEC SF-A | Fixed: whole-repo tracked and untracked filename sweeps and every hit are recorded below; `.superpowers/` does not exist. |
| SPEC SF-B | Fixed: case-insensitive NINA and all 28 removed exports audited across planning, root Markdown, all docs including verification, src, tests, scripts and configs. Every hit is classified below; active routing examples remain. Removed-workspace handoff/backlog items now carry dated removal notes. |
| SPEC SF-C | Fixed: acceptance item 7 restores exactly "No generic MIDI mapping is displayed as tested before user acceptance." Its original audit row now records preservation of that rule. |
| SPEC SF-D | Lead disposition applied: `docs/verification/nina-devices-hardware-acceptance.md` and `docs/verification/nina-devices-release-evidence.md` remain deleted as NINA docs. Verification files are unchanged except the two deleted NINA docs, which N3 removes as NINA docs. All other verification history is N4-owned. |
| SPEC N-1 | Fixed: `.planning/NEW-CHAT-HANDOFF-2026-10-02.md` saved-setup deletion backlog item has an adjacent dated removal note. |
| SPEC N-2 | Fixed: Mixed planning records now says retained with dated removal notes; the unchanged disposition is explicitly superseded. |
| STANDARDS SF-1 | Fixed: shellJourney now proves the Overview h1 is visible immediately after its Overview click, before returning to Transfer. |
| STANDARDS SF-2 | Fixed after verifying premise: OP-XY brand has `--opxy-chassis: linear-gradient(180deg, #1d1d1d 0%, #0b0b0b 55%, #050505 100%)` in both light/dark. Live Chromium computed both as `linear-gradient(rgb(29, 29, 29) 0%, rgb(11, 11, 11) 55%, rgb(5, 5, 5) 100%)`, with transparent backgroundColor beneath it. Restored image-first extraction, white fallback, theme-control light/dark loop, and <0.15 bound; added alpha=1 for every stop. No CSS change or invented bound. |
| STANDARDS N-1 | Fixed: normalizer returns boolean, preserves `window.history.state`, and updates initial routeRef only on actual rewrite. routeRef is already initialized to the current hash; supported-route mount needs no unconditional assignment. History-event synchronization still updates routeRef after its modal guard, since updating it while normalizing would suppress the actual view transition. |
| STANDARDS N-2 | Fixed: round-1 test inventory explicitly marked superseded; previous cold-review table remains historical; authoritative round-2 old/new table follows. |
| STANDARDS N-3 | Fixed: real-browser legacy test pushes stale Devices then Library without events from Transfer, goes Back, and asserts Overview h1 plus normalized Overview URL with assertion auto-waiting only. |
| STANDARDS N-4 | Already covered: unchanged `browserSession.test.ts`, test "publishes selected-route lease ownership reactively and cancels queued work on takeover", asserts selectedOutputOwner is stem-capture immediately after acquire (:501–502), undefined after release (:513–514), and queued/active work rejection without any native send. No UI or browserSession.ts change needed. |
| STANDARDS N-5 | Fixed: test comment and launch contract state a standalone requirement: secondary shortcuts stay under 96px tall at 1440px. Numeric bound stays <96. |

### Round-2 test integrity: old versus new (base e6ad3a3 → final source)

These are additions or strengthened replacements. No test removed/skipped, no snapshot edited, and no wait, timeout or retry added.

| Location | Old assertion/setup | New assertion/setup |
| --- | --- | --- |
| exhaustive-surfaces shellJourney | Overview click, then immediately Transfer click | Same clicks; between them `expect(getByRole('heading', { level: 1, name: 'What are you working on?' })).toBeVisible()` proves the navigation occurred. Transfer choice/name assertions unchanged. |
| studio-appearance defaults test / Theme independence test | Single default-theme brand check parsed backgroundColor RGB only, `<0.15`; could pass transparent black | Check moved to Theme independence test under OP-XY: select both light and dark using Theme; choose backgroundImage first then backgroundColor, fallback white; parse every rgb/rgba stop; assert alpha `toBe(1)` and same weighted luminance `toBeLessThan(0.15)` for each stop. All defaults/persistence/independence assertions retained. |
| StudioShell legacy reload cases | replaceState(null); Overview heading, hash, history length, drum tab | replaceState({ restoredSetup: 'legacy' }); all four assertions retained plus `expect(history.state).toEqual(historyState)` in all three route variants. |
| studio-design-contract legacy history | Direct legacy load, hashchange, Back to Transfer; heading/URL assertions | All steps/assertions retained; from Transfer push stale Devices then Library without events; goBack; assert exact Overview h1 visible and URL `/#\/studio\/overview$/`. |
| studio-design-contract desktop shortcut height | `expect(libraryBox.height).toBeLessThan(96)` justified by deleted gear | Identical assertion and 1440px viewport; comment/contract state standalone secondary-shortcut compactness requirement. |
| browserSession lease owner | selectedOutputOwner stem-capture after acquire and undefined after release | Identical, retained and freshly executed in the unit gate. |

Focused Vitest: **2 files / 40 passed / 0 failed**, including unchanged session ownership test and all route variants with history-state preservation.


### SF-A whole-repository filename sweep

Executed `git ls-files | grep -iE 'nina|devices'` over the whole repo (no folder restriction). Exactly four tracked hits:

| Tracked hit | Disposition |
| --- | --- |
| `src/components/common/MidiDeviceSelector.tsx` | Retain generic MIDI input selector used by drum/multisample, no Devices-workspace dependency |
| `src/test/components/MidiDeviceSelector.test.tsx` | Retain generic MIDI-input selector coverage |
| `src/test/context/legacyDevicesTab.test.ts` | Retain legacy cookie fallback and supported-cookie positive control |
| `tests/e2e/recordingFakeDeviceSetup.ts` | Retain synthetic audio-device test setup |

Executed `git ls-files --others --exclude-standard | grep -iE 'nina|devices'` with exactly two hits:

| Untracked hit | Disposition |
| --- | --- |
| `output/playwright/opxy-light-20260930/devices-1440.png` | Retain pre-existing historical screenshot on disk; outside product, no text consumers; not staged/committed |
| `output/playwright/opxy-light-20260930/devices-390.png` | Retain pre-existing historical screenshot on disk; outside product, no text consumers; not staged/committed |

There are **no tracked output images named devices-*** in this checkout (`git ls-files output/` checked). `.superpowers/` does not exist. No filename hit was removed speculatively.

### SF-B case-insensitive NINA and removed-export sweep

Read each deleted production module at `9845ef2` using `git show 9845ef2:<path>`; extracted every top-level exported declaration (28 total, including those without "devices"):

| Removed module | Exported symbols swept |
| --- | --- |
| `src/components/devices/DevicesWorkspace.tsx` | `DevicesWorkspaceProps`, `DevicesWorkspace` |
| `src/components/devices/useDevicesWorkspace.ts` | `DevicesMidiSession`, `DevicesSetupStore`, `DevicesWorkspaceStatus`, `HardwareObservation`, `UseDevicesWorkspaceOptions`, `useDevicesWorkspace` |
| `src/midi/ccProfile.ts` | `CUSTOM_CC_PROFILE_ID`, `CcProfileId`, `CcSlot`, `createCcSlots`, `slotsFromLegacyNina`, `validateCcSlots`, `buildCcMessage` |
| `src/midi/deviceSetup.ts` | `DEVICE_SETUP_STORAGE_KEY`, `DeviceSetup`, `CustomDeviceSetup`, `StoredDeviceSetup`, `parseDeviceSetup`, `serializeDeviceSetup`, `DeviceSetupStore` |
| `src/midi/ninaProfile.ts` | `NINA_PROFILE`, `NinaParameterId`, `NinaDesiredValues`, `NinaValuesValidation`, `validateNinaValues`, `buildNinaCc` |

Scope: all tracked and unignored files under `.planning/` including hidden files, root `*.md` and all root configs, `docs/` including **all docs/verification**, `src/`, `tests/`, `scripts/`, `.github/`. Binary files were excluded from text matching. Case-insensitive `nina` and a case-insensitive word-boundary alternation of all 28 exported names were applied to every text file. Report self references are classified rather than recursively generating their own audit. Exact per-file matching line numbers are preserved in `/tmp/n3-round2-gates/consumer-audit.json`; the table compresses only consecutive line-number ranges.

**Zero removed-export consumers remain in src/, tests/, scripts/, .github/ or configs.** NINA source/test occurrences are retained route-example IDs or generic fixture values. All matching files, including historical export hits, are listed here:

| File | `nina` lines (case-insensitive) | Removed-export lines | Disposition for every listed hit |
| --- | --- | --- | --- |
| `.planning/.continue-here.md` | 100, 119, 128, 133, 140, 335 | 119, 128 | Retain history/routing examples; removed-workspace pointers and backlog items have adjacent dated removal notes (JSON sibling fields) |
| `.planning/HANDOFF.json` | 45-46, 116, 122, 246, 567 | 115 | Retain history/routing examples; removed-workspace pointers and backlog items have adjacent dated removal notes (JSON sibling fields) |
| `README.md` | 113 | — | Retain NINA as routing example / historical unvalidated hardware constraint |
| `docs/landing/GRAPH.md` | 27, 64, 89 | 89 | Retain governing N3 removal contract (lead-owned) |
| `docs/landing/N3-report.md` | Audit self references (237 lines at audit point) | Audit self references (404 lines at audit point) | Retain audit self references and historical old/new examples; no executable consumer |
| `docs/superpowers/plans/2026-09-05-auto-multisampling.md` | 35 | — | Retain NINA as routing example / historical unvalidated hardware constraint |
| `docs/superpowers/plans/2026-09-22-studio-system-visual-redesign.md` | 16 | — | Retain NINA as routing example / historical unvalidated hardware constraint |
| `docs/superpowers/specs/2026-09-05-auto-multisampling-design.md` | 3, 17, 21 | — | Retain NINA as routing example / historical unvalidated hardware constraint |
| `docs/verification/auto-sampling-hardware-check.md` | 3, 5, 7-8, 10, 26 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/auto-sampling-review.md` | 18 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/auto-sampling.md` | 10, 36, 58 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/ci-followthrough-2026-10-02/directory-standard-check.log` | — | 277 | Historical verification only; untouched, N4 removes |
| `docs/verification/ci-followthrough-2026-10-02/final-chromium.log` | 641 | 183-184, 194, 204, 214, 322, 495 | Historical verification only; untouched, N4 removes |
| `docs/verification/ci-followthrough-2026-10-02/final-standard.log` | — | 264 | Historical verification only; untouched, N4 removes |
| `docs/verification/ci-followthrough-2026-10-02/policy-standard-check.log` | — | 277 | Historical verification only; untouched, N4 removes |
| `docs/verification/functional-audit-2026-09-27/component-map.md` | 92 | 51-52, 91 | Historical verification only; untouched, N4 removes |
| `docs/verification/functional-audit-2026-09-27/control-inventory.md` | — | 189, 237-266 | Historical verification only; untouched, N4 removes |
| `docs/verification/functional-audit-2026-09-27/fable-review.md` | — | 45, 60 | Historical verification only; untouched, N4 removes |
| `docs/verification/functional-audit-2026-09-27/function-coverage.json` | 17779, 17787, 17795, 17803 | 7435, 7443, 7451, 7454, 7459, 7467, 7475, 7483, 7491, 7499, 7507, 7515, 7523, 7531, 7539, 7547, 7555, 7563, 7571, 7579, 7587, 7595, 7603, 7611, 7619, 7627, 7635, 7643, 7651, 7659, 7667, 7675, 7683, 7691, 7699, 7707, 7715, 7723, 7731, 7739, 7747, 7755, 7763, 7771, 7779, 7787, 7795, 7803, 7811, 7814, 7819, 7827, 7835, 7843, 7851, 7859, 7867, 7875, 7883, 7891, 7899, 7907, 7915, 7923, 7931, 7939, 7947, 7955, 7963, 7971, 7979, 7987, 7995, 8003, 8011, 8019, 8027, 8035, 8043, 8051, 8059, 8067, 8075, 8083, 8091, 8099, 8107, 8115, 8123, 8131, 8139, 8147, 8155, 8163, 8171, 8179, 8187, 8195, 8203, 8211, 8219, 8227, 8235, 8243, 8251, 8259, 8267, 17603, 17611, 17619, 17627, 17635, 17643, 17651, 17659, 17667, 17675, 17683, 17691, 17699, 17707, 17715, 17723, 17731, 17739, 17747, 17755, 17763, 17771 | Historical verification only; untouched, N4 removes |
| `docs/verification/functional-audit-2026-09-27/function-coverage.md` | 2231-2234 | 938-1042, 2209-2230 | Historical verification only; untouched, N4 removes |
| `docs/verification/functional-audit-2026-09-27/remediation-source-manifest.json` | — | 39 | Historical verification only; untouched, N4 removes |
| `docs/verification/functional-audit-2026-09-27/source-inventory.json` | 178522, 178526, 178530, 178534 | 73543, 73792, 73921, 73930, 94375-94376, 94387, 94396, 94405, 94414, 94423, 94432, 94441, 94450, 94459, 94468, 94477, 94486, 94495, 94504, 94513, 94522, 94531, 94540, 94549, 94558, 94567, 94576, 94585, 94594, 94603, 94692, 94701, 94710, 94719, 94728, 94737, 94746, 94755, 94764, 94773, 94782, 94791, 94800, 94809, 94818, 94827, 94836, 94845, 94854, 94863, 94872, 94881, 94890, 94899, 94908, 94957, 94966, 94975, 94984, 94993, 95002, 95011, 95020, 95029, 95038, 95047, 95056, 95065, 95074, 95083, 95092, 95101, 95110, 95119, 95128, 95137, 95146, 95155, 95164, 95173, 95182, 95191, 95200, 95209, 95218, 95227, 95236, 95245, 95254, 95263, 95272, 95281, 95290, 95299, 95308, 95317, 95326, 95335, 95344, 95353, 95362, 95371, 95380, 95389, 95398, 95409-95410, 95421, 95430, 95439, 95448, 95457, 95466, 95475, 95484, 95493, 95502, 95511, 95520, 95529, 95538, 95547, 95556, 95567-95568, 95579, 95588, 95597, 95606, 95617-95618, 95629, 95638, 95647, 95656, 95665, 95674, 95683, 95692, 95701, 95710, 95719, 95728, 95737, 95746, 95755, 95764, 95773, 95782, 95791, 95800, 95809, 95818, 95827, 95836, 95845, 95894, 95903, 95912, 95921, 95930, 95939, 95948, 95957, 95966, 95975, 95984, 95993, 96002, 96011, 96020, 96029, 96038, 96047, 96056, 96065, 96074, 96083, 96092, 96101, 96110, 96139, 96148, 96157, 96166, 96175, 96184, 96193, 96202, 96211, 96220, 96229, 96238, 96247, 96256, 96265, 96274, 96283, 96292, 96301, 96310, 96319, 96328, 96337, 96346, 96355, 96364, 96373, 96382, 96391, 96400, 96409, 96418, 96427, 96436, 96445, 96454, 96463, 96472, 96481, 96490, 96499, 96508, 96517, 96526, 96535, 96544, 96553, 96562, 96571, 96580, 96591-96592, 96603, 96612, 96621, 96630, 96641-96642, 96653, 96662, 96671, 96680, 96689, 96698, 96707, 96716, 96725, 96734, 96743, 96752, 96761, 96770, 96779, 96788, 96797, 96806, 96815, 96824, 96833, 96842, 96851, 96900, 96909, 96918, 96927, 96936, 96945, 96954, 96963, 96972, 96981, 96990, 96999, 97008, 97017, 97026, 97035, 97044, 97053, 97062, 97071, 97080, 97089, 97098, 97127, 97136, 97145, 97154, 97163, 97172, 97181, 97190, 97199, 97208, 97217, 97226, 97235, 97244, 97253, 97262, 97271, 97280, 97289, 97298, 97307, 97316, 97325, 97334, 97343, 97352, 97361, 97370, 97379, 97388, 97397, 97406, 97415, 97424, 97433, 97442, 97451, 97460, 97469, 97478, 97487, 97496, 97505, 97514, 97523, 97532, 97543-97544, 97555, 97564, 97573, 97582, 97591, 97600, 97609, 97618, 97627, 97636, 97645, 97654, 97663, 97672, 97681, 97690, 97699, 97708, 97717, 97726, 97735, 97744, 97833, 97842, 97851, 97860, 97869, 97878, 97887, 97896, 97905, 97914, 97923, 97932, 97941, 97950, 97959, 97968, 97977, 97986, 97995, 98004, 98013, 98022, 98071, 98080, 98089, 98098, 98107, 98116, 98125, 98134, 98143, 98152, 98161, 98170, 98179, 98188, 98197, 98206, 98215, 98224, 98233, 98242, 98251, 98260, 98269, 98278, 98287, 98296, 98305, 98314, 98323, 98332, 98341, 98350, 98359, 98368, 98377, 98386, 98395, 98404, 98413, 98422, 98431, 98440, 98449, 98458, 98469-98470, 98481, 98490, 98499, 98508, 98517, 98526, 98535, 98544, 98555-98556, 98567, 98576, 98585, 98594, 98603, 98612, 98621, 98630, 98641-98642, 98653, 98662, 98671, 98680, 98689, 98698, 98707, 98716, 98727-98728, 98739, 98748, 98757, 98766, 98775, 98784, 98793, 98802, 98813-98814, 98825, 98834, 98843, 98892, 98901, 98910, 98939, 98948, 98957, 98966, 98975, 98984, 98995-98996, 99007, 99016, 99105, 99114, 99163, 99172, 99181, 99190, 99201-99202, 99213, 99222, 99231, 99240, 99249, 99258, 99267, 99276, 99285, 99294, 99303, 99312, 99401, 99410, 99419, 99428, 99437, 99446, 99455, 99464, 99473, 99482, 99491, 99500, 99549, 99558, 99567, 99576, 99585, 99594, 99603, 99612, 99621, 99630, 99639, 99648, 99657, 99666, 99675, 99684, 99693, 99702, 99711, 99720, 99729, 99738, 99747, 99756, 99767-99768, 99779, 99788, 99797, 99806, 99815, 99824, 99833, 99842, 99851, 99860, 99869, 99878, 99887, 99896, 99905, 99914, 99923, 99932, 99941, 99950, 99959, 99968, 99977, 99986, 99995, 100004, 100013, 100022, 100031, 100040, 100049, 100058, 100069-100070, 100203-100204, 100215, 100224, 100233, 100242, 100291, 100300, 100309, 100318, 100347, 100356, 100365, 100374, 100383, 100392, 100401, 100410, 100421-100422, 100433, 100442, 100451, 100460, 100469, 100478, 100487, 100496, 100505, 100514, 100523, 100532, 100541, 100550, 100559, 100568, 100577, 100586, 100595, 100604, 100613, 100622, 100631, 100640, 100649, 100658, 100667, 100676, 100685, 100694, 100703, 100712, 100723-100724, 100735, 100744, 100753, 100842, 100851, 100860, 100909, 100918, 100927, 100936, 100945, 100954, 100965-100966, 100977, 100986, 100995, 101004, 101013, 101022, 101031, 101120, 101129, 101138, 101147, 101156, 101165, 101174, 101223, 101232, 101241, 101250, 101259, 101268, 101277, 101286, 101295, 101304, 101313, 101322, 101331, 101340, 101351-101352, 101363, 101452, 101501, 101510, 101521-101522, 101533, 101622, 101671, 101680, 101691-101692, 101703, 101792, 101841, 101850, 101861-101862, 101995-101996, 102007, 102016, 102025, 102034, 102123, 102132, 102141, 102150, 102199, 102208, 102217, 102226, 102235, 102244, 102253, 102262, 102273-102274, 102285, 102294, 102303, 102312, 102323-102324, 102335, 102344, 102353, 102362, 102373-102374, 102385, 102394, 102403, 102412, 102421, 102430, 102439, 102448, 102457, 102466, 102475, 102484, 102493, 102502, 102511, 102520, 102531-102532, 102543, 102552, 102561, 102570, 102579, 102588, 102597, 102606, 102615, 102624, 102633, 102642, 102651, 102660, 102669, 102678, 102689-102690, 102701, 102710, 102719, 102728, 172990, 172994, 172998-172999, 173002, 173006, 173010, 173014, 173018, 173022, 173026, 173030, 173034, 173038, 173042, 173046, 173050, 173054, 173058, 173062, 173066, 173070, 173074, 173078, 173082, 173086, 173090, 173094, 173098, 173102, 173106, 173110, 173114, 173118, 173122, 173126, 173130, 173134, 173138, 173142, 173146, 173150, 173154, 173158, 173162, 173166, 173170, 173174, 173178, 173182-173183, 173186, 173190, 173194, 173198, 173202, 173206, 173210, 173214, 173218, 173222, 173226, 173230, 173234, 173238, 173242, 173246, 173250, 173254, 173258, 173262, 173266, 173270, 173274, 173278, 173282, 173286, 173290, 173294, 173298, 173302, 173306, 173310, 173314, 173318, 173322, 173326, 173330, 173334, 173338, 173342, 173346, 173350, 173354, 173358, 173362, 173366, 173370, 173374, 173378, 173382, 173386, 173390, 173394, 173398, 173402, 173406, 173410, 178438, 178442, 178446, 178450, 178454, 178458, 178462, 178466, 178470, 178474, 178478, 178482, 178486, 178490, 178494, 178498, 178502, 178506, 178510, 178514, 178518 | Historical verification only; untouched, N4 removes |
| `docs/verification/improvement-assessment-2026-09-05.md` | 15, 23, 32, 72 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/multisample-stage2-genspark/design-risk-args.json` | 1 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/multisample-stage2-genspark/design-risk-brief.md` | 3, 20, 26, 29-30, 33, 62 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/multisample-stage2-genspark/design-risk-result.json` | 1 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/multisample-stage2-genspark/design-risk-review.md` | 11 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/multisample-stage2-genspark/implementation-contract.md` | 9 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-final-check-3.log` | — | 255 | Historical verification only; untouched, N4 removes |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-review.diff` | 348 | 100-101, 335-336, 347 | Historical verification only; untouched, N4 removes |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-sol-review.txt` | — | 20, 26, 38, 54, 68-69, 72, 79, 106 | Historical verification only; untouched, N4 removes |
| `docs/verification/proactive-review-2026-10-02/followthrough/resume-source-manifest.json` | — | 8, 23 | Historical verification only; untouched, N4 removes |
| `docs/verification/proactive-review-2026-10-02/followthrough/review.diff` | 153, 338, 400 | 146-147, 152-153, 156, 320-321, 337 | Historical verification only; untouched, N4 removes |
| `docs/verification/proactive-review-2026-10-02/genspark-fable-functional-review.txt` | — | 90 | Historical verification only; untouched, N4 removes |
| `docs/verification/proactive-review-2026-10-02/genspark-sol-ux-review.txt` | — | 40, 51, 57, 60-61, 76, 78, 120, 124, 154 | Historical verification only; untouched, N4 removes |
| `docs/verification/sampling-workflow-improvements-2026-09-18.md` | 7, 42, 53, 60 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/studio-restoration-2026-09-27.md` | — | 136 | Historical verification only; untouched, N4 removes |
| `docs/verification/unattended-completion.md` | 11 | — | Historical verification only; untouched, N4 removes |
| `docs/verification/when-you-return.md` | 3, 8-10, 13, 15, 18-19, 21, 29, 38, 46, 59, 61 | — | Historical verification only; untouched, N4 removes |
| `src/components/common/AutoSamplingPanel.tsx` | 48, 81, 95, 119, 156, 779 | — | Retain hardware-routing example/profile ID or fixture, unrelated to removed workspace |
| `src/test/components/AutoSamplingPanel.test.tsx` | 533, 542, 551, 689, 692, 746, 749, 773, 817, 865, 949, 1028, 1161 | — | Retain hardware-routing example/profile ID or fixture, unrelated to removed workspace |
| `src/test/components/RecordingModal.test.tsx` | 984, 1048, 1101, 1164 | — | Retain hardware-routing example/profile ID or fixture, unrelated to removed workspace |
| `src/test/components/UXRecording.test.tsx` | 116 | — | Retain hardware-routing example/profile ID or fixture, unrelated to removed workspace |
| `src/test/midi/browserSession.test.ts` | 99, 111, 135, 147, 165, 182, 191, 209, 221, 228, 241, 243, 251, 254, 275, 286, 300, 308, 320, 346, 355, 386, 395, 425, 437, 440, 451, 459, 468, 480, 497, 501, 519, 529, 552, 564, 582, 600, 754, 765, 788, 804, 832, 844, 869, 881, 898, 905, 919, 926 | — | Retain generic MIDI port IDs or library tag fixtures, unrelated to removed workspace |
| `src/test/midi/routeLease.test.ts` | 7, 10, 15, 20, 23, 26, 36, 39, 42-43 | — | Retain generic MIDI port IDs or library tag fixtures, unrelated to removed workspace |
| `tests/e2e/final-coverage-gaps.spec.ts` | 374, 390, 404, 410 | — | Retain hardware-routing example/profile ID or fixture, unrelated to removed workspace |
| `tests/e2e/library-workflow.spec.ts` | 70, 79, 133 | — | Retain generic MIDI port IDs or library tag fixtures, unrelated to removed workspace |

NINA matches: 19 verification files (historical; N4), one root Markdown file, three non-landing/non-verification docs, plus the explicit landing audit/contract and retained source/test fixtures above. Three planning files now contain dated removal annotations; routing-example mentions remain. No verification history was changed.


### Round-2 fresh final gates (supersede all earlier gate totals)

Product/test repair commit: `019f9b2c9776623838aaf9a81e834ca06c529c39`. Audit/history/contract repair commit: `4a9ace427441493f359df9a5a61799bae15c3cd6`. No product/test source changed after the fresh build; this closeout changes only the report.

Fresh `npm run check` exited 0: typecheck, lint, **123 files / 1,283 unit tests**, production build and PWA verification (**89 unique precache URLs**) all passed. `npm run format:check` exited 0. Logs: `/tmp/n3-round2-gates/check.log` and `/tmp/n3-round2-gates/format.log`.

| Gate | Passed | Failed | Flaky | Existing skips | Exit |
| --- | --- | --- | --- | --- | --- |
| Full production Chromium | 279 | 0 | 0 | 6 | 0 |
| Functional Firefox | 90 | 0 | 0 | 1 | 0 |
| Functional WebKit | 91 | 0 | 0 | 0 | 0 |
| Functional Mobile Chrome | 84 | 0 | 0 | 7 | 0 |
| Functional Mobile Safari | 84 | 0 | 0 | 7 | 0 |
| CI=1 visual | 12 | 0 | 0 | 0 | 0 |

All browser gates ran after the fresh build on the final product/test source. Exact argv/env and exits: `/tmp/n3-round2-gates/results.json`. The 22 functional spec paths were extracted from the current `.github/workflows/quality.yml` and recorded in `/tmp/n3-round2-gates/functional-specs.json`. Full and functional runs used `PLAYWRIGHT_PRODUCTION=1`, `--workers=1`, list/JSON reporters, and the existing no-retry local policy. Visual used `CI=1`, its existing config, retries 0 and `updateSnapshots: none`. JSON results confirm **zero retry attempts** in every gate. Per-project counts: `/tmp/n3-round2-gates/totals.json`; complete logs/JSON: `chromium.log/json`, `functional.log/json`, `visual.log/json` in that directory.

Final boundary audit: all three planning records remain; removed-workspace pointers/backlog items have dated notes. `git diff --name-status 9845ef2 HEAD -- docs/verification` lists only the two approved deleted NINA docs; every other verification file is untouched. `routeLease.ts`, `browserSession.ts`, `browserSession.test.ts`, STATUS, `.github/` and snapshots are unchanged from the assigned base. Five test-regenerated tracked output images were restored to their pre-run HEAD bytes; the pre-existing untracked `output/playwright/opxy-light-20260930/` remains. No output artifact was staged/committed, no push occurred, and no other engine/delegate was used.

All round-2 findings have the dispositions above. Implementation and requested gates are delivered; **lead-owned cold SPEC/STANDARDS re-review, assertion-change approval and N3 acceptance remain pending**. These synthetic/browser results do not establish physical hardware acceptance.
