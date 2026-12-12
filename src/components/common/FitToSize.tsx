import { useEffect, useRef, useState } from 'react';
import { Button } from '@carbon/react';
import { useAppContext } from '../../context/AppContext';
import {
  findFitPlan,
  fitAction,
  fitSourceIsCurrent,
  type FitResult,
  type FitSettings,
  type Instrument,
} from '../../utils/fitToSize';
import { AUDIO_CONSTANTS } from '../../utils/constants';
import { processingButtonStyle } from './processingButtonStyle';

function describeSettings(plan: FitSettings) {
  return `${plan.sampleRate ? `${plan.sampleRate / 1000} kHz` : 'original sample rate (unchanged)'} / ${plan.channels === 1 ? 'mono' : 'original channels (unchanged)'} / ${plan.bitDepth ? `${plan.bitDepth}-bit` : 'original bit depth (unchanged)'}`;
}

export function FitToSize({
  instrument,
  includeUnassigned,
  disabled = false,
}: {
  instrument: Instrument;
  includeUnassigned: boolean;
  disabled?: boolean;
}) {
  const { state, dispatch } = useAppContext();
  const [result, setResult] = useState<FitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const justApplied = useRef(false);
  const settings = instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
  const samples = instrument === 'drum' ? state.drumSamples : state.multisampleFiles;
  const importedPreset =
    instrument === 'drum' ? state.importedDrumPreset : state.importedMultisamplePreset;
  useEffect(() => {
    if (justApplied.current) {
      justApplied.current = false;
      return;
    }
    setApplied(false);
  }, [instrument, settings, samples, importedPreset, state.midiNoteMapping, includeUnassigned]);
  useEffect(() => () => controller.current?.abort(), []);
  const current =
    result &&
    result.source.instrument === instrument &&
    fitSourceIsCurrent(state, result) &&
    result.source.includeUnassigned === includeUnassigned;
  const measure = async () => {
    if (busy || disabled) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError(null);
    setResult(null);
    setApplied(false);
    try {
      const proposal = await findFitPlan(state, instrument, includeUnassigned, {
        signal: request.signal,
      });
      if (!request.signal.aborted) setResult(proposal);
    } catch (failure) {
      if (!request.signal.aborted)
        setError(failure instanceof Error ? failure.message : 'Could not measure export.');
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  };
  return (
    <section aria-labelledby="fit-size-title" aria-busy={busy}>
      <h3 id="fit-size-title">Fit to size</h3>
      <p>
        Find one export plan for all included samples. Budget:{' '}
        {AUDIO_CONSTANTS.PATCH_SIZE_LIMIT.toLocaleString('en-US')} bytes of complete audio files,
        including metadata.
      </p>
      <Button
        style={processingButtonStyle}
        size="sm"
        kind="secondary"
        disabled={disabled}
        aria-disabled={busy || disabled}
        onClick={() => void measure()}
      >
        {busy ? 'Measuring export…' : 'Find fit plan'}
      </Button>
      {busy && <p role="status">Measuring encoded audio files…</p>}
      {result && !applied && (
        <>
          <p role="status" aria-label="Fit plan">
            {result.status !== 'cannot-fit'
              ? `${result.status === 'already-fits' ? 'Already fits. ' : ''}${describeSettings(result.plan)}. ${result.bytes.toLocaleString('en-US')} / ${result.budget.toLocaleString('en-US')} bytes.`
              : `Cannot fit. Shortfall: ${result.shortfall.toLocaleString('en-US')} bytes (${result.bytes.toLocaleString('en-US')} / ${result.budget.toLocaleString('en-US')} bytes at ${describeSettings(result.measuredSettings)}).`}
          </p>
          {!current && (
            <p role="status">Samples or settings changed. Find a new fit plan before applying.</p>
          )}
          {result.status === 'fits' && (
            <Button
              style={processingButtonStyle}
              size="sm"
              disabled={!current || busy || disabled}
              onClick={() => {
                try {
                  if (result.source.includeUnassigned !== includeUnassigned)
                    throw new Error('Export membership changed. Find a new fit plan.');
                  const action = fitAction(state, result);
                  if (action) {
                    justApplied.current = true;
                    dispatch(action);
                    setApplied(true);
                  }
                } catch (failure) {
                  setError(failure instanceof Error ? failure.message : 'Could not apply fit.');
                }
              }}
            >
              Apply fit plan
            </Button>
          )}
        </>
      )}
      {applied && result?.status === 'fits' && (
        <p role="status">
          Fit plan applied. {describeSettings(result.plan)}. {result.bytes.toLocaleString('en-US')}{' '}
          / {result.budget.toLocaleString('en-US')} bytes. Undo restores the previous export
          settings during this session.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
