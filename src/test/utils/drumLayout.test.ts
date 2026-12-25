import { describe, expect, it } from 'vitest';
import {
  changePadNote,
  DRUM_LAYOUT,
  leavePadOut,
  namedPad,
  padNote,
  readPadLayout,
  STANDARD_LAYOUT,
  standardNotes,
} from '../../utils/drumLayout';
import { extractKeyIndexFromMarker } from '../../utils/op1DrumPresetParser';

/** The General MIDI percussion list, as far as the OP-XY has a pad for the sound. */
const GENERAL_MIDI: Record<number, string> = {
  35: 'Acoustic Bass Drum',
  36: 'Bass Drum 1',
  37: 'Side Stick',
  38: 'Acoustic Snare',
  39: 'Hand Clap',
  40: 'Electric Snare',
  41: 'Low Floor Tom',
  42: 'Closed Hi Hat',
  45: 'Low Tom',
  46: 'Open Hi-Hat',
  47: 'Low-Mid Tom',
  49: 'Crash Cymbal 1',
  50: 'High Tom',
  51: 'Ride Cymbal 1',
  54: 'Tambourine',
  56: 'Cowbell',
  63: 'Open Hi Conga',
  64: 'Low Conga',
  69: 'Cabasa',
  70: 'Maracas',
  73: 'Short Guiro',
  75: 'Claves',
  76: 'Hi Wood Block',
  81: 'Open Triangle',
};

describe('the pads of the OP-XY', () => {
  it('each have a name and the note that plays that sound', () => {
    expect(DRUM_LAYOUT.map(({ name, note }) => [name, GENERAL_MIDI[note]])).toEqual([
      ['kick', 'Bass Drum 1'],
      ['kick alt', 'Acoustic Bass Drum'],
      ['snare', 'Acoustic Snare'],
      ['snare alt', 'Electric Snare'],
      ['rim', 'Side Stick'],
      ['hand clap', 'Hand Clap'],
      ['tambourine', 'Tambourine'],
      ['shaker', 'Maracas'],
      ['closed hi-hat', 'Closed Hi Hat'],
      ['clave', 'Claves'],
      ['open hi-hat', 'Open Hi-Hat'],
      ['cabasa', 'Cabasa'],
      ['low tom', 'Low Tom'],
      ['ride cymbal', 'Ride Cymbal 1'],
      ['mid-tom', 'Low-Mid Tom'],
      ['crash cymbal', 'Crash Cymbal 1'],
      ['hi-tom', 'High Tom'],
      ['cowbell', 'Cowbell'],
      ['triangle', 'Open Triangle'],
      ['low tom alt', 'Low Floor Tom'],
      ['low conga', 'Low Conga'],
      ['wood stick', 'Hi Wood Block'],
      ['hi-conga', 'Open Hi Conga'],
      ['guiro', 'Short Guiro'],
    ]);
    expect(new Set(DRUM_LAYOUT.map(({ note }) => note)).size).toBe(24);
  });

  it('are named with their number, counted from 1', () => {
    expect(namedPad(8)).toBe('pad 9, closed hi-hat');
  });

  it('are found by the markers of an OP-1 kit as before', () => {
    for (const { name } of DRUM_LAYOUT)
      expect(extractKeyIndexFromMarker(-1, name.toUpperCase())).toBe(
        // The first name that is contained decides, also for "kick alt".
        DRUM_LAYOUT.findIndex((other) => name.includes(other.name)),
      );
    expect(extractKeyIndexFromMarker(-1, 'something else')).toBeNull();
  });
});

describe('the notes that were chosen for the pads', () => {
  it('are the standard ones until one is changed, and again when that is undone', () => {
    const changed = changePadNote(leavePadOut(STANDARD_LAYOUT, 3, true), 8, 44);
    expect(padNote(STANDARD_LAYOUT, 8)).toBe(42);
    expect([padNote(changed, 8), padNote(changed, 9)]).toEqual([44, 75]);
    expect(changePadNote(changed, 8, 42).notes).toEqual({});
    // Which pads are recorded is another matter.
    expect(standardNotes(changed)).toEqual({ ...STANDARD_LAYOUT, leftOut: [3] });
    expect(leavePadOut(changed, 3, false).leftOut).toEqual([]);
    expect(leavePadOut(changed, 3, true).leftOut).toEqual([3]);
  });

  it('are read as they were stored', () => {
    const layout = { inOrder: true, notes: { 0: 24, 8: 44 }, leftOut: [3, 23] };
    expect(readPadLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
  });

  it.each([undefined, null, 7, 'order', [], {}])('are the standard ones for a stored %o', (value) =>
    expect(readPadLayout(value)).toEqual(STANDARD_LAYOUT),
  );

  it.each([true, false])('keep the choice between both ways, in order: %s', (inOrder) =>
    expect(readPadLayout({ inOrder })).toEqual({ ...STANDARD_LAYOUT, inOrder }),
  );

  it('fall back to the standard one by one where the stored value is damaged', () => {
    expect(
      readPadLayout({
        inOrder: 'yes',
        notes: {
          0: 24,
          1: '37',
          2: 128,
          3: -1,
          4: 36.5,
          5: null,
          24: 60,
          '-1': 60,
          '07': 61,
          x: 9,
        },
        leftOut: [2, 2, 24, -1, '4', null, 1.5],
      }),
    ).toEqual({ inOrder: true, notes: { 0: 24 }, leftOut: [2] });
    expect(readPadLayout({ inOrder: true, notes: [60, 61], leftOut: { 0: 1 } })).toEqual({
      inOrder: true,
      notes: {},
      leftOut: [],
    });
  });
});
