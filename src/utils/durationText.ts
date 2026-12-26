/** "3 minutes", "40 seconds". */
export function durationText(seconds: number) {
  return seconds < 90 ? `${Math.ceil(seconds)} seconds` : `${Math.round(seconds / 60)} minutes`;
}
