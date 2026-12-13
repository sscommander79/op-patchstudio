import { resampledImportNotice, type SampleRateSource } from '../../utils/sampleRateStatus';
export function SampleRateNotice({ sample }: { sample?: SampleRateSource | null }) {
  const notice = sample && resampledImportNotice(sample);
  return notice ? (
    <p role="status" className="sample-rate-notice">
      {notice}
    </p>
  ) : null;
}
