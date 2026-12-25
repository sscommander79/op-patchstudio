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
import { friendlySize } from '../../utils/deviceExportPreflight';
import { processingButtonStyle } from './processingButtonStyle';

const NOT_APPLIED = 'Samples or settings changed. The fit plan was not applied.';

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
  const [committing, setCommitting] = useState<string | null>(null);
  /** The running measurement, and nothing once it has settled. */
  const controller = useRef<AbortController | null>(null);
  const settings = instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
  const samples = instrument === 'drum' ? state.drumSamples : state.multisampleFiles;
  const importedPreset =
    instrument === 'drum' ? state.importedDrumPreset : state.importedMultisamplePreset;
  useEffect(
    () => setApplied(false),
    [instrument, settings, samples, importedPreset, state.midiNoteMapping, includeUnassigned],
  );
  // Success is announced only once the project confirms it. This runs after the effect above, so
  // the change made by the plan itself does not count as a later edit.
  const receipt =
    state.guardedEditResult?.operationId === committing ? state.guardedEditResult : undefined;
  useEffect(() => {
    if (!receipt) return;
    setCommitting(null);
    if (receipt.status === 'applied') setApplied(true);
    else setError(NOT_APPLIED);
  }, [receipt]);
  // Closing the dialog or leaving the page ends the job, and its own status region with it.
  useEffect(
    () => () => {
      if (!controller.current) return;
      controller.current.abort();
      controller.current = null;
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: `fit-stopped-${crypto.randomUUID()}`,
          type: 'info',
          title: 'fit stopped',
          message: 'Nothing was changed.',
        },
      });
    },
    [dispatch],
  );
  const current =
    result &&
    result.source.instrument === instrument &&
    fitSourceIsCurrent(state, result) &&
    result.source.includeUnassigned === includeUnassigned;
  const measure = async () => {
    if (busy || disabled) return;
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
      if (!request.signal.aborted) {
        controller.current = null;
        setBusy(false);
      }
    }
  };
  let message = '';
  if (busy) message = 'Measuring encoded audio files…';
  else if (result) {
    const bytes = `${result.bytes.toLocaleString('en-US')} / ${result.budget.toLocaleString('en-US')} bytes`;
    if (result.status === 'cannot-fit')
      message = `Cannot fit. Shortfall: ${result.shortfall.toLocaleString('en-US')} bytes (${bytes} at ${describeSettings(result.measuredSettings)}).`;
    else {
      const plan = `${describeSettings(result.plan)}. ${bytes}.`;
      if (applied || receipt?.status === 'applied')
        message = `Fit plan applied. ${plan} Undo restores the previous export settings during this session.`;
      else message = `${result.status === 'already-fits' ? 'Already fits. ' : ''}${plan}`;
    }
    if (!applied && !receipt && !current)
      message += ' Samples or settings changed. Find a new fit plan before applying.';
  }
  return (
    <section aria-labelledby="fit-size-title">
      <h3 id="fit-size-title">Fit to size</h3>
      <p>
        Looks for the sample rate, channels and bit depth with which all sounds fit into{' '}
        {friendlySize(AUDIO_CONSTANTS.PATCH_SIZE_LIMIT)}, the smallest change first. Nothing changes
        until you apply it.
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
      {/* One region, mounted before it has anything to say and never inside aria-busy: screen
          readers may skip text that arrives together with its region or in a busy one. */}
      <p role="status" aria-label="Fit plan">
        {message}
      </p>
      {result?.status === 'fits' && !applied && receipt?.status !== 'applied' && (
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
                setError(null);
                setCommitting(action.payload.operationId);
                dispatch(action);
              }
            } catch (failure) {
              setError(failure instanceof Error ? failure.message : 'Could not apply fit.');
            }
          }}
        >
          Apply fit plan
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
