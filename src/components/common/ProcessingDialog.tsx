import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Checkbox, NumberInput, Select, SelectItem } from '@carbon/react';
import { useAppContext } from '../../context/AppContext';
import { matchesProject } from '../../utils/projectHistory';
import {
  DEFAULT_CLEANUP_OPTIONS,
  prepareCleanup,
  samplesOf,
  type CleanupOptions,
} from '../../utils/audioCleanup';
import { placeOf } from '../../utils/drumPlaces';
import { AccessibleDialog } from './AccessibleDialog';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { processingButtonStyle } from './processingButtonStyle';
import { UndoLossWarning } from './UndoLossWarning';

const SAMPLES_CHANGED =
  'Samples changed while Processing was open, so nothing was cleaned up. Look at what is ticked, then apply again.';
const PROJECT_CHANGED =
  'The project changed while this question was open. Your samples were not changed. Apply cleanup again to decide.';

interface ProcessingProps {
  instrument: 'drum' | 'multisample';
  focusedIndex: number;
}

export function ProcessingButton({ instrument, focusedIndex }: ProcessingProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState('');
  const trigger = useRef<HTMLElement | null>(null);
  return (
    <>
      <Button
        style={processingButtonStyle}
        kind="secondary"
        size="sm"
        onClick={(event) => {
          trigger.current = event.currentTarget;
          setOutcome('');
          setOpen(true);
        }}
      >
        Processing
      </Button>
      {/* Always mounted, and outside the dialog: the dialog is gone when there is a result to tell. */}
      <span className="studio-visually-hidden" role="status" aria-label="Cleanup result">
        {outcome}
      </span>
      {open && (
        <ProcessingDialog
          instrument={instrument}
          focusedIndex={focusedIndex}
          onClose={() => setOpen(false)}
          onApplied={setOutcome}
          returnFocus={trigger.current}
        />
      )}
    </>
  );
}

export function ProcessingDialog({
  instrument,
  focusedIndex,
  onClose,
  onApplied,
  returnFocus,
}: ProcessingProps & {
  onClose: () => void;
  onApplied?: (message: string) => void;
  returnFocus?: HTMLElement | null;
}) {
  const { state, dispatch } = useAppContext();
  const latestState = useRef(state);
  latestState.current = state;
  const samples = samplesOf(state, instrument);
  /** The one running job. Only its owner may offer a result, and aborting it stops the worker. */
  const job = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const loaded = samples.flatMap((sample, index) =>
    sample?.isLoaded && sample.audioBuffer ? [{ sample, index }] : [],
  );
  const [selected, setSelected] = useState(
    () => new Set(loaded.some(({ index }) => index === focusedIndex) ? [focusedIndex] : []),
  );
  /** The cleanup offered to the project and not yet settled, also while its question is open. */
  const offer = useRef<{
    operationId: string;
    count: number;
    agreed: boolean;
    samples: typeof samples;
  } | null>(null);
  // Sounds can come, go or change places while the window is open. Those that were ticked stay ticked, wherever
  // they are now, and a running job for them ends. Without any of them there is nothing left that the window
  // was opened for; only when it was at work, it stays to say why it stopped.
  const shown = useRef(samples);
  useLayoutEffect(() => {
    const before = shown.current;
    if (before === samples) return;
    shown.current = samples;
    const kept = [...selected]
      .map((index) => placeOf(samples, before[index], index))
      .filter((place) => place >= 0);
    if (selected.size && !kept.length && !job.current && !offer.current) onClose();
    else setSelected(new Set(kept));
    if (!job.current) return;
    job.current.abort();
    job.current = null;
    setProgress(null);
    setError(SAMPLES_CHANGED);
  }, [samples, selected, onClose]);
  const [options, setOptions] = useState<CleanupOptions>({ ...DEFAULT_CLEANUP_OPTIONS });
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState(false);
  const applyButton = useRef<HTMLButtonElement>(null);
  const wasAsked = useRef(false);
  useLayoutEffect(() => {
    if (!question && wasAsked.current) {
      const apply = applyButton.current;
      // Without a ticked sound Apply takes no focus.
      if (apply?.disabled) apply.form?.querySelector<HTMLElement>('input:enabled')?.focus();
      else apply?.focus();
    }
    wasAsked.current = question;
  }, [question]);
  const hasOperations =
    options.trim || options.fadeInMs > 0 || options.fadeOutMs > 0 || options.removeDc;
  const all = loaded.length > 0 && loaded.every(({ index }) => selected.has(index));
  const numericControls = [
    ['thresholdDb', 'Silence threshold (dBFS)', -160, 0],
    ['preRollMs', 'Pre-roll (ms)', 0, undefined],
    ['fadeInMs', 'Fade in (ms)', 0, undefined],
    ['fadeOutMs', 'Fade out (ms)', 0, undefined],
  ] as const;
  const valid = numericControls.every(
    ([key, , min, max]) =>
      Number.isFinite(options[key]) &&
      options[key] >= min &&
      (max === undefined || options[key] <= max),
  );
  const working = progress !== null;
  const locked = question || working;

  // Close only once the project confirms it took the result; a refusal is explained instead.
  // Before paint, so no frame shows neither the progress nor the answer.
  const receipts = state.guardedEditResults;
  useLayoutEffect(() => {
    const offered = offer.current;
    const receipt = receipts?.find(({ operationId }) => operationId === offered?.operationId);
    if (!offered || !receipt) return;
    if (receipt.status === 'undo-loss') {
      setQuestion(true);
      return;
    }
    offer.current = null;
    if (receipt.status === 'applied') {
      const { count, agreed } = offered;
      onApplied?.(
        `Cleanup applied to ${count} ${count === 1 ? 'sample' : 'samples'}. ${
          agreed ? 'It cannot be undone.' : `Undo restores ${count === 1 ? 'it' : 'them'}.`
        }`,
      );
      onClose();
    } else {
      setQuestion(false);
      const samplesNow = samplesOf(latestState.current, instrument);
      setError(samplesNow === offered.samples ? PROJECT_CHANGED : SAMPLES_CHANGED);
    }
  }, [receipts, instrument, onApplied, onClose]);
  /** Ends the running job or the open question, and says so once. */
  const stop = useCallback(() => {
    const notice = {
      id: `cleanup-stopped-${crypto.randomUUID()}`,
      type: 'info' as const,
      title: 'cleanup stopped',
      message: 'Your samples were not changed.',
    };
    if (job.current) {
      job.current.abort();
      job.current = null;
      dispatch({ type: 'ADD_NOTIFICATION', payload: notice });
    } else if (offer.current) {
      const { operationId } = offer.current;
      offer.current = null;
      dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId, notice } });
    }
  }, [dispatch]);
  /** Cancel, Escape and the backdrop. Stops first: the dialog may be there a moment longer. */
  const close = () => {
    stop();
    onClose();
  };
  // Leaving the page takes the dialog away without closing it.
  useEffect(() => stop, [stop]);

  const apply = async () => {
    if (job.current || offer.current) return;
    if (!valid || !selected.size || !hasOperations) {
      setError('Choose samples and enable at least one valid cleanup operation.');
      return;
    }
    const controller = new AbortController();
    job.current = controller;
    const total = selected.size;
    setError(null);
    setProgress({ done: 0, total });
    // Enter in a field also submits, and that field is about to be disabled.
    applyButton.current?.focus();
    try {
      const action = await prepareCleanup(state, instrument, [...selected], options, {
        signal: controller.signal,
        onProgress: (done) => {
          if (job.current === controller) setProgress({ done, total });
        },
      });
      if (job.current !== controller) return;
      // From here to the dispatch nothing waits, and everything is read from the project as it
      // is now, not as it was when the job started.
      const current = latestState.current;
      if (!matchesProject(current, action.payload.expected)) throw new Error(SAMPLES_CHANGED);
      offer.current = {
        operationId: action.payload.operationId,
        count: total,
        agreed: false,
        samples: samplesOf(current, instrument),
      };
      dispatch(action);
    } catch (failure) {
      if (job.current === controller)
        setError(failure instanceof Error ? failure.message : 'Cleanup failed.');
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress(null);
      }
    }
  };
  return (
    <AccessibleDialog
      className="studio-dialog studio-processing-dialog"
      labelledBy="processing-title"
      onClose={close}
      returnFocus={returnFocus}
    >
      <h2 id="processing-title">Processing</h2>
      <p>
        Apply cleanup to selected samples. Undo is available when the change fits the session
        history budget. Saved audio survives reload; Undo history resets.
      </p>
      <form
        onKeyDown={ignoreHeldEnter}
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        {/* Far from the button that asks, so its second press meets no answer. */}
        {question && (
          <UndoLossWarning
            backLabel="Back to cleanup"
            onBack={() => {
              if (!offer.current) return;
              const { operationId, samples: asked } = offer.current;
              offer.current = null;
              dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId } });
              setQuestion(false);
              if (asked !== samples) setError(SAMPLES_CHANGED);
            }}
            onConfirm={() => {
              if (!offer.current) return;
              offer.current.agreed = true;
              const { operationId } = offer.current;
              dispatch({ type: 'APPLY_WITHOUT_UNDO', payload: { operationId } });
            }}
          />
        )}
        <fieldset>
          <legend>Samples to process</legend>
          <Checkbox
            id="processing-select-all"
            labelText="Select all"
            checked={all}
            indeterminate={selected.size > 0 && !all}
            disabled={!loaded.length || locked}
            onChange={(_event, { checked }) =>
              setSelected(new Set(checked ? loaded.map(({ index }) => index) : []))
            }
          />
          {loaded.map(({ sample, index }) => (
            <Checkbox
              key={index}
              disabled={locked}
              id={`processing-sample-${index}`}
              labelText={`${index + 1}. ${sample.name}`}
              checked={selected.has(index)}
              onChange={(_event, { checked }) =>
                setSelected((previous) => {
                  const next = new Set(previous);
                  if (checked) next.add(index);
                  else next.delete(index);
                  return next;
                })
              }
            />
          ))}
          {!loaded.length && <p>No loaded samples.</p>}
        </fieldset>
        <Checkbox
          disabled={locked}
          id="processing-trim"
          labelText="Trim silence"
          checked={options.trim}
          onChange={(_event, { checked }) => setOptions({ ...options, trim: checked })}
        />
        <div style={{ display: 'grid', gap: '1rem', marginBlock: '1rem' }}>
          {numericControls.map(([key, label, min, max]) => (
            <NumberInput
              key={key}
              disabled={locked}
              id={`processing-${key}`}
              label={label}
              value={Number.isNaN(options[key]) ? '' : options[key]}
              min={min}
              max={max}
              step={key === 'thresholdDb' ? 1 : 0.1}
              allowEmpty
              invalid={
                !Number.isFinite(options[key]) ||
                options[key] < min ||
                (max !== undefined && options[key] > max)
              }
              invalidText="Enter a value within the allowed range."
              onChange={(_event, { value }) =>
                setOptions({ ...options, [key]: value === '' ? Number.NaN : Number(value) })
              }
            />
          ))}
          <Select
            disabled={locked}
            id="processing-curve"
            labelText="Fade curve"
            value={options.curve}
            onChange={(event) =>
              setOptions({ ...options, curve: event.target.value as CleanupOptions['curve'] })
            }
          >
            <SelectItem value="linear" text="Linear" />
            <SelectItem value="equal-power" text="Equal-power" />
          </Select>
        </div>
        <Checkbox
          disabled={locked}
          id="processing-dc"
          labelText="Remove DC offset"
          checked={options.removeDc}
          onChange={(_event, { checked }) => setOptions({ ...options, removeDc: checked })}
        />
        <p>
          Trim keeps the pre-roll before the first signal in either channel. Entirely quiet clips
          keep their length. DC removal runs last and can shift fade endpoint levels.
        </p>
        <p role="status">
          {progress && (
            <>
              Cleaning up {progress.total} {progress.total === 1 ? 'sample' : 'samples'}…
              {progress.total > 1 && (
                <span aria-hidden="true">
                  {' '}
                  {progress.done} of {progress.total} done
                </span>
              )}
            </>
          )}
        </p>
        {!hasOperations && <p>Enable at least one cleanup operation.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="studio-utility-actions">
          <Button
            ref={applyButton}
            style={processingButtonStyle}
            type="submit"
            disabled={!selected.size || !valid || !hasOperations || question}
            aria-disabled={working || undefined}
          >
            {working ? 'Cleaning up…' : 'Apply cleanup'}
          </Button>
          <Button style={processingButtonStyle} type="button" kind="secondary" onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
