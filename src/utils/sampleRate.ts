/** Web Audio exposes rates as WebIDL float; preserve the original double in metadata. */
export const sampleRatesEqual = (left: number, right: number): boolean =>
  Math.fround(left) === Math.fround(right);
/** Lowest rate admitted for native project audio payloads. Source headers remain informational. */
export const MINIMUM_SOURCE_SAMPLE_RATE = 8000;
