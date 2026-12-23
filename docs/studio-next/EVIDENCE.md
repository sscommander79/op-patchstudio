# Studio next: evidence log

## S1: why Pigments did not fade in the earlier runs (closed 2026-12-23)

**Conclusion: the note-off was lost between the test host and the plugin. The app contributed nothing to it.**

- Pigments was loaded 54 times with the test host alone playing it: no app, no browser, no MIDI bus. In 2 loads the note kept ringing after its note-off. Sending the same note-off once more made it fade at once, so the first one had not taken effect.
- In the app runs that rang on, the host's log shows exactly one note-on and one note-off per note, and the level measured inside the host was as loud as the recording.
- Not separated: whether Pigments or the host's direct `MusicDeviceMIDIEvent` call loses the event. The machine was heavily loaded, and the host also lost some note-ons.
- The older recordings were not measured again; they show the same pattern.
- With the new defaults, healthy Pigments loads give takes of 5.0 to 5.7 s without a warning, and loads with a stuck note give "still ringing" warnings on every take.

Measured 2026-12-23 at `8e4db16`, hold 1 s, Release tail up to 6 s:

| Instrument | Take lengths for notes 48 / 60 / 72 | Warnings |
|---|---|---|
| Serum | 1.81 / 1.80 / 1.80 s | none |
| Massive | 1.81 / 1.80 / 1.81 s | none |
| Pigments, healthy | 5.00 / 5.67 / 5.60 s | none |
| Pigments, stuck note | 7.01 s each | on every take |

Analog Lab V gave no complete run (one stuck note, one lost note-on in the host). It is measured again in Z.
