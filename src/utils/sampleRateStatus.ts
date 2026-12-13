export interface SampleRateSource {
  originalSampleRate?: number;
  decodedSampleRate?: number;
  resampled?: boolean;
  audioBuffer?: AudioBuffer | null;
}
/** Legacy mismatches are derived at read time; saved assets are never rewritten. */
export function isResampledSource(sample: SampleRateSource): boolean {
  const decodedRate = sample.audioBuffer?.sampleRate ?? sample.decodedSampleRate;
  return (
    sample.resampled === true ||
    Boolean(
      sample.originalSampleRate &&
        decodedRate &&
        !sampleRatesEqual(sample.originalSampleRate, decodedRate),
    )
  );
}
export function resampledImportNotice(sample: SampleRateSource): string | undefined {
  if (!isResampledSource(sample)) return;
  return `Resampled import: original ${sample.originalSampleRate ?? 'unknown'} Hz; decoded ${sample.audioBuffer?.sampleRate ?? sample.decodedSampleRate ?? 'unknown'} Hz. Keep original is disabled. Choose an explicit sample rate for export. Re-importing the source restores native-rate audio.`;
}
import { sampleRatesEqual } from './sampleRate';
