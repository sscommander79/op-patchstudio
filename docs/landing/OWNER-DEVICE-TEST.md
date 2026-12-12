# OP-PatchStudio landing: owner device test sheet

**How to use**
1. Run every check on the build of the exact candidate named in the landing PR description.
2. For each check, tick one of ☐P (Pass) ☐F (Fail) ☐N (Not run) and add a note on any Fail.
3. Report back "device sheet passed" or list the failures. Every **(R)** check must be Pass before you report "device sheet passed". The optional checks may be Not run.

**Prerequisites**
- OP-XY firmware version: ______ · how you copy presets to the OP-XY (USB / app / card): ______
- Test audio: **fixture A**, a stereo WAV with distinctive left/right content (for example a click or voice on the left channel only, 1 s of silence before and after it); **fixture B**, a stereo WAV of sustained sound from the first to the last sample (a tone or pad, about 3 s, louder on the left); a 44.1 kHz WAV; a 32-bit float WAV; and enough long stereo 44.1 kHz 16-bit WAVs for checks 8–9.
- Auto-sampler wiring: computer or audio interface MIDI out → synth MIDI in, and synth audio out → interface audio in.
- An iPhone or iPad with VoiceOver; a Mac with Chrome. For checks 15 and 16 you need presets exported by the OP-XY itself, one drum and one multisample.

## A. Playback on the OP-XY
- ☐P ☐F ☐N **1 (R)** Drum: load samples on several pads, including the first and last. Export ("Download OP-XY preset"), copy it over and load it. Expect: each pad plays its own sample, and pad positions match the pad numbers in the app.
- ☐P ☐F ☐N **2 (R)** Multisample: load 3 or more samples with distinct roots (for example C2, C3, C4). Export, copy and load. Expect: each note plays the right sample at the right pitch, each covers the key range shown under the app's keyboard, with no gaps, and the lowest and highest keys are covered.
- ☐P ☐F ☐N **3 (R)** In that multisample, exclude one sample and export again. Expect: it is absent on the device and its keys are covered by the neighbours.

## B. Native-rate fidelity, float source
- ☐P ☐F ☐N **4 (R)** Import the 44.1 kHz WAV, set the sample-rate setting to **Keep original**, export, and load it on the OP-XY.
  - Play it at its assigned root (or drum pad), with no processing, no tuning or pitch offset, and no playback-length or trim changes.
  - Compare the whole sample against the original played on your computer. Expect: same pitch, same duration, nothing cut off.
- ☐P ☐F ☐N **5 (R)** Import the 32-bit float WAV and export it. Expect: the app shows a notice that it is converted (to 24-bit), and on the OP-XY it plays at the right level with no clipping or crackle.

## C. Processed export (Processing, in Advanced settings)
- ☐P ☐F ☐N **6 (R)** In both a drum and a multisample preset, run Processing, export, transfer, and play every processed pad or key plus one untouched copy of the same fixture. Each case below uses its own fresh copy of the named fixture, with only that case's operations on. Check each of:
  - **Trim (fixture A):** trim silence on (defaults −60 dBFS, 5 ms pre-roll). Expect: about 2 s shorter, starting about 5 ms before the first sound and ending right after the last, with the attack not cut.
  - **Fades (fixture B, trim off):** short (about 10 ms) and long (about 500 ms) fade in and fade out, with both curves. Expect: no clicks, the long fade is clearly audible against the untouched copy, and equal-power sounds fuller at its midpoint than linear.
  - **DC removal (fixture B):** on its own, then combined with fades; also once on fixture A combined with trim. Expect: no click or thump at the start or end, and sensible tail levels.
  - **Stereo and assignment (fixture A):** the left-only content stays on the left, and pad or key assignment, pitch and duration are right. Loop points still sound sensible after trimming.
- ☐P ☐F ☐N **7 (R)** On a fresh copy of fixture A, apply only the Trim case once (nothing else applied since). Undo once, export, play. Expect: the original sound and markers. Re-apply Trim, wait for autosave, reload the page. Expect: the processed sound is still there and Undo starts unavailable.

## D. Fitted export (Fit to size, in the export dialog)
Size measure: the total size of the WAV/AIFF audio files inside the exported ZIP, not counting `patch.json` or ZIP overhead. The budget is 8,388,608 bytes (8 MiB). To get your own number, unzip the export and add up the audio file sizes. The dialog shows its number as "bytes / 8,388,608 bytes".
- ☐P ☐F ☐N **8 (R)** "Fits after conversion": a multisample built from several long stereo 44.1 kHz 16-bit files totalling about 2 minutes (about 21 MB, well over 8 MiB).
  - Write down the starting sample rate, channels and bit depth first.
  - Open **Find fit plan** then **Apply fit plan**. Export and transfer. Expect: the dialog's byte count matches your unzipped total and is at or under 8,388,608, every region plays at the right pitch and length, and quality is acceptable.
  - Undo once. Expect: the rate, channels and bit depth are exactly the starting values you wrote down. Re-apply, reload. Expect: the fitted settings persist and Undo is empty.
- ☐P ☐F ☐N **9 (R)** "Cannot fit": a project still too big at the lowest setting (11.025 kHz mono 8-bit is 11,025 bytes/s; 8,388,608 ÷ 11,025 ≈ 761 s ≈ 12.7 min). Use more than about 13 minutes of audio in total, for example 24 samples of about 40 s each. Run **Find fit plan**. Expect: "Cannot fit" naming the byte shortfall, no Apply button, and settings, audio and Undo unchanged. Do not transfer.

## E. Auto-sampler with a real synth
- ☐P ☐F ☐N **10 (R)** Wire the synth as above. In the auto-sampling step, choose the MIDI output and audio input, press "Play a test note", then record a short note range. Expect: the synth sounds, the notes are recorded at the right pitches, and the exported result plays correctly on the OP-XY.

## F. Visual baselines
The 12 reference pictures are in `tests/visual/studio-visual.spec.ts-snapshots/` (full-page, macOS Chromium).
- ☐P ☐F ☐N **11 (R)** Appearance switch set to the default **OP-1 Field**. For both light and dark (set your system or browser colour scheme), at 1440 × 1000 and at 390 × 844, open: the launch screen, the empty drum workbench (open Advanced settings, close it, click an empty area to clear focus), and the loaded drum workbench (Advanced settings → Load demo kit, wait for the "Studio Seed loaded" notice to disappear, close Advanced settings, click an empty area to clear focus). Expect: each matches its reference picture (launch, drum-empty, drum) apart from a small build-marker/version label difference, with no clipped text, overlaps or unreadable labels.
- ☐P ☐F ☐N **12 (R)** Switch the Appearance to **OP-XY**, light scheme, at 390 px wide, at normal and at 200% text size (the tests simulate this by doubling the root font size, not by page zoom). Expect: panel text, buttons and table controls are readable and not clipped, focus outlines are visible when you Tab through the table row actions, and there is no sideways scroll.

## G. iPhone / iPad
- ☐P ☐F ☐N **13 (R)** In Safari, swipe up and down starting over the drum keyboard and the bank tabs. Expect: the page scrolls from the gaps and bank tabs; pads still play on tap and a swipe on a pad does not scroll the page.
- ☐P ☐F ☐N **14 (R)** With VoiceOver on, open each dialog from the state below. Expect: controls have sensible names, and each message is announced.
  - **Processing:** load distinct source files (not copies of one sample), about 7 minutes of stereo 44.1 kHz audio in total (the Undo step must keep more than 128 MiB: each replaced decoded buffer counts once at 8 bytes per stereo frame, 7 × 60 × 44,100 × 8 ≈ 148 MB > 134 MB), select all, turn on **Fade in** (any value above 0; Apply cleanup stays disabled with no operation on) so every sample changes, and press **Apply cleanup**. Expect: "This change is too large to keep in Undo. Applying it clears all Undo history for this session." with **Apply without Undo**, and focus on that button. **Back to cleanup** puts focus back on **Apply cleanup**. Closing or Escape puts focus back on the **Processing** button.
  - **Fit:** in the project from check 8, **Find fit plan** announces the plan and offers **Apply fit plan**. In the project from check 9 it announces "Cannot fit" and the shortfall. Focus stays on **Find fit plan** while it measures. Closing the dialog puts focus back on the **Download OP-XY preset** button you used.

## H. Check existing preset
- ☐P ☐F ☐N **15 (R)** Open **Check existing preset** on a drum preset and on a multisample preset exported by the OP-XY (ZIP or folder). Expect: zero errors. Compare each warning against what the OP-XY actually does when it loads that preset.
- ☐P ☐F ☐N **16 (R)** Open it on a deliberately bad copy (for example a missing sample file or an out-of-range marker). Expect: the error names the entry. Afterwards your source files are unchanged, and the app's current project and Undo history are unchanged.

## Also worth checking (optional)
- ☐P ☐F ☐N **17** Run complete presets through **Check existing preset**, and for each record the checker's classification and what the OP-XY does when you load it, separately:
  - a drum preset with more than 24 regions (checker expects an error);
  - a multisample preset with more than 24 regions (expects a warning);
  - a preset containing a 48 kHz sample (expects a warning).
- ☐P ☐F ☐N **18** Folder input containing symlinks: note what the checker does on each browser. (ZIP symlinks must always be rejected.)
- ☐P ☐F ☐N **19** VoiceOver on **Check existing preset**: pickers, results, Tab and Escape, and where focus lands after success, error and cancel.
- ☐P ☐F ☐N **20** Drum export with the unassigned-samples option on and off. Expect: sample counts and pad positions match the app.
- ☐P ☐F ☐N **21** Rotate the phone while holding a pad, and change drum banks on the phone. Expect: no double-play or stuck pad.
- ☐P ☐F ☐N **22** Two multisample samples with the same root: the app flags it and blocks export until you pick replace, nearest free key or cancel.

**Result:** device sheet passed / failed checks: ______ · date ______
