export interface PcmHazards {
  sanitisedSamples: number;
  clippedSamples: number;
}
export interface PcmQuantisation extends PcmHazards {
  values: Int32Array;
}

/** Steps 1–2 of every PCM path: non-finite to zero, then clamp. */
export function sanitisePcmSample(value: number): number {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

/** Preflight needs counts only, never a channel-sized integer allocation. */
export function countPcm24Hazards(samples: ArrayLike<number>): PcmHazards {
  let sanitisedSamples = 0;
  let clippedSamples = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i];
    if (!Number.isFinite(value)) sanitisedSamples++;
    else if (value < -1 || value > 1) clippedSamples++;
  }
  return { sanitisedSamples, clippedSamples };
}

export function quantisePcm24Sample(sample: number): number {
  const value = sanitisePcmSample(sample);
  const scaled = value * (value < 0 ? 8388608 : 8388607);
  const magnitude = Math.abs(scaled);
  const integral = Math.floor(magnitude);
  // Adding 0.5 can itself round a double just below a half up to the tie.
  const rounded = Math.sign(scaled) * (integral + (magnitude - integral >= 0.5 ? 1 : 0));
  return Math.max(-8388608, Math.min(8388607, rounded));
}

/** Exact double inputs are preserved; allocating adapter retained for unit tests. */
export function quantisePcm24(samples: ArrayLike<number>): PcmQuantisation {
  const values = new Int32Array(samples.length);
  for (let i = 0; i < samples.length; i++) values[i] = quantisePcm24Sample(samples[i]);
  return { values, ...countPcm24Hazards(samples) };
}
