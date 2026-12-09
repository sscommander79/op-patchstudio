export interface PcmQuantisation {
  values: Int32Array;
  sanitisedSamples: number;
  clippedSamples: number;
}

/** Convert channel samples without first reducing double-precision inputs to float32. */
export function quantisePcm24(samples: ArrayLike<number>): PcmQuantisation {
  const values = new Int32Array(samples.length);
  let sanitisedSamples = 0;
  let clippedSamples = 0;
  for (let i = 0; i < samples.length; i++) {
    let value = samples[i];
    if (!Number.isFinite(value)) {
      value = 0;
      sanitisedSamples++;
    }
    if (value < -1 || value > 1) {
      value = Math.max(-1, Math.min(1, value));
      clippedSamples++;
    }
    const scaled = value * (value < 0 ? 8388608 : 8388607);
    const rounded = Math.sign(scaled) * Math.floor(Math.abs(scaled) + 0.5);
    values[i] = Math.max(-8388608, Math.min(8388607, rounded));
  }
  return { values, sanitisedSamples, clippedSamples };
}
