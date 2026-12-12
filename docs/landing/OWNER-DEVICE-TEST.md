# OP-PatchStudio landing: owner device test sheet

**How to use**
1. Run every check on the build of the exact candidate named in the landing PR description.
2. Mark each check **Pass** or **Fail** (tick the box, add a note on a fail).
3. Report back "device sheet passed", or list the failing check numbers.

**Prerequisites:** OP-XY firmware version: ______ · how you copy presets to the OP-XY (USB / app / card): ______ · a real synth with MIDI out and audio in for the auto-sampler · an iPhone or iPad with VoiceOver · a few WAV files, including one at 44.1 kHz, one 32-bit float, and some stereo.

Items marked **(R)** are required for "device sheet passed". The rest are under "Also worth checking".

## A. Drum and multisample playback on the OP-XY
- [ ] **1 (R)** Build a drum preset with samples on several pads, including the first and last pad. Export it ("Download OP-XY preset"), copy it over and load it. Expect: each pad plays its own sample, and pad positions match the pad numbers in the app.
- [ ] **2 (R)** Build a multisample preset with 3 or more roots (for example C2, C3, C4). Export, copy and load it. Expect: every note plays its sample at the right pitch, each sample covers the key range shown under the app's keyboard, with no gaps, and the lowest and highest keys are covered.
- [ ] **3 (R)** In that multisample, untick (exclude) one sample and export again. Expect: the excluded sample is absent on the device and its keys are taken by the neighbours.

## B. Native-rate fidelity
- [ ] **4 (R)** Import a 44.1 kHz WAV (a held tone or a clear sample). Set the sample rate to **Keep original** and export it. Play the exported sample on the OP-XY, then play the original on your computer. Expect: same pitch, same speed and length, nothing sped up or slowed down.

## C. Float source
- [ ] **5 (R)** Import a 32-bit float WAV and export it. Expect: a "converted to 24-bit" style notice, then on the OP-XY the sample plays at the right level with no clipping or crackle.

## D. Processed and fitted exports
- [ ] **6 (R)** Open **Processing** (Advanced settings). Apply trim silence plus a fade in and fade out to a drum preset and a multisample preset (use stereo samples). Export, transfer and play every processed pad or key plus one untouched sample. Expect: right assignment and pitch, stereo not swapped, clean attack and end, no clicks.
- [ ] **7 (R)** Before reloading: Undo the processing once, export, play. Expect: the original sound and loop points. Re-apply, wait for autosave, reload the page. Expect: the processed sound is still there and Undo starts unavailable.
- [ ] **8 (R)** With a project over the size limit, open **Fit to size** in the export dialog and apply the plan. Export and transfer. Expect: the size shown matches the exported files, every region plays at the right pitch and length, and quality is acceptable. Undo once: all rate, mono and bit-depth settings return together. Re-apply, reload: the fitted settings persist.
- [ ] **9 (R)** With a project that is too big to fit even at the lowest settings, open **Fit to size**. Expect: it says it cannot fit and names the shortfall, and nothing changes. Do not transfer.

## E. Auto-sampler with a real synth
- [ ] **10 (R)** Connect your synth (MIDI out and audio in). In the app's auto-sampling step, choose the MIDI output and audio input, press "Play a test note", then record a short range. Expect: the synth plays, the notes are recorded at the right pitches, and you can export the result and play it on the OP-XY.

## F. Visual check of the refreshed baselines
- [ ] **11 (R)** Open the 12 pictures in `tests/visual/studio-visual.spec.ts-snapshots/`: launch, empty drum workbench and loaded drum workbench (Studio Seed kit), each desktop and narrow, light and dark. Load the same screens in the app on a Mac in Chrome. Expect: they look the same, with no clipped text or overlaps and readable status labels.
- [ ] **12 (R)** On a 390 px phone, with default and larger text, check the OP-XY light appearance (panel text, buttons, table controls) and the Advanced settings table (Tab through row actions). Expect: everything is readable and not clipped, focus outlines are visible, and there is no sideways scroll.

## G. iPhone / iPad (real iOS)
- [ ] **13 (R)** In Safari, swipe up and down starting over the drum keyboard and the bank tabs. Expect: the page scrolls from the gaps and bank tabs; pads still play on tap and do not scroll the page.
- [ ] **14 (R)** With VoiceOver on, open **Processing**, then the **Fit to size** dialog. Expect: controls are announced with sensible names, results and warnings are read out (including "Apply without Undo"), and Escape or Close returns focus to where you were.

## H. Check existing preset
- [ ] **15 (R)** Open **Check existing preset** on a real preset exported from the OP-XY (ZIP or folder). Expect: zero errors, and any warnings are plausible.
- [ ] **16 (R)** Open it on a deliberately bad preset (for example a missing sample file or an out-of-range marker). Expect: the error names the entry. Your original files are unchanged.

## Also worth checking (not required)
- [ ] **17** Import a 48 kHz file, then one over 24 regions. Expect: the checker's warnings match what the OP-XY actually does on load.
- [ ] **18** Folder input with symlinks in the folder: note what the checker does on each browser. (ZIP symlinks should always be rejected.)
- [ ] **19** VoiceOver on **Check existing preset**: pickers, results, Tab and Escape, and focus after success, error and cancel.
- [ ] **20** Drum export with "include unassigned" on and off. Expect: the sample counts and pad positions match the app.
- [ ] **21** Processing options one at a time and combined (short and long fades, both curves, DC removal alone). Expect: no clicks, tail levels sensible, loop points still sensible after trim.
- [ ] **22** Rotate the phone while holding a pad; use bank change on the phone. Expect: no double-play or stuck pad.
- [ ] **23** Duplicate roots in a multisample: the app flags them and blocks export until you pick replace, nearest free key or cancel.

**Result:** device sheet passed / failed checks: ______  · date ______
