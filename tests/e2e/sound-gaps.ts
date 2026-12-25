/*
 * Whether the sound itself was damaged by the browser, measured apart from what the application
 * makes of it. A test may repeat a recording because of this, and never because of an answer of
 * the application.
 */

/**
 * Places in a recorded output where the source of the sound stood still: silence in both channels,
 * after which the tone goes on where it had stopped. A gain or a cut cannot do that, because the
 * tone would have gone on beneath it. The channels are the sine and the cosine of one tone.
 */
export function standstills([left, right]: number[][], frequency: number, rate: number) {
  const found: Array<{ frame: number; length: number }> = [];
  const phase = (frame: number) => Math.atan2(left[frame], right[frame]) / (2 * Math.PI);
  const isSilent = (frame: number) => left[frame] === 0 && right[frame] === 0;
  for (let frame = 1; frame < left.length; frame += 1) {
    if (!isSilent(frame) || isSilent(frame - 1)) continue;
    let end = frame;
    while (end < left.length && isSilent(end)) end += 1;
    if (end === left.length) break;
    const passed = phase(end) - phase(frame - 1) - frequency / rate;
    const cycles = Math.abs(passed - Math.round(passed));
    const length = end - frame;
    const beneath = (length * frequency) / rate;
    // Clearly nearer to a tone that stood still than to one that went on.
    if (length >= 128 && cycles < 0.01 && Math.abs(beneath - Math.round(beneath)) > 0.05)
      found.push({ frame, length });
    frame = end;
  }
  return found;
}
