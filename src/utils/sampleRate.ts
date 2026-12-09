/** Web Audio exposes rates as WebIDL float; preserve the original double in metadata. */
export const sampleRatesEqual = (left: number, right: number): boolean =>
  Math.fround(left) === Math.fround(right);
