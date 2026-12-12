import { useRef, useState } from 'react';
import { Button, Checkbox, NumberInput, Select, SelectItem } from '@carbon/react';
import { appReducer, useAppContext, type AppAction } from '../../context/AppContext';
import { canRetainUndoSnapshot } from '../../utils/projectHistory';
import {
  buildCleanupAction,
  DEFAULT_CLEANUP_OPTIONS,
  type CleanupOptions,
} from '../../utils/audioCleanup';
import { AccessibleDialog } from './AccessibleDialog';

interface ProcessingProps {
  instrument: 'drum' | 'multisample';
  focusedIndex: number;
}

export function ProcessingButton({ instrument, focusedIndex }: ProcessingProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  return (
    <>
      <Button
        style={{
          color: 'var(--studio-text)',
          backgroundColor: 'var(--studio-panel)',
          border: '1px solid var(--studio-text)',
        }}
        kind="secondary"
        size="sm"
        onClick={(event) => {
          trigger.current = event.currentTarget;
          setOpen(true);
        }}
      >
        Processing
      </Button>
      {open && (
        <ProcessingDialog
          instrument={instrument}
          focusedIndex={focusedIndex}
          onClose={() => setOpen(false)}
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
  returnFocus,
}: ProcessingProps & { onClose: () => void; returnFocus?: HTMLElement | null }) {
  const { state, dispatch } = useAppContext();
  const samples = instrument === 'drum' ? state.drumSamples : state.multisampleFiles;
  const openingSamples = useRef(samples);
  const loaded = samples.flatMap((sample, index) =>
    sample?.isLoaded && sample.audioBuffer ? [{ sample, index }] : [],
  );
  const [selected, setSelected] = useState(
    () => new Set(loaded.some(({ index }) => index === focusedIndex) ? [focusedIndex] : []),
  );
  const [options, setOptions] = useState<CleanupOptions>({ ...DEFAULT_CLEANUP_OPTIONS });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ action: AppAction; samples: typeof samples } | null>(
    null,
  );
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
  const apply = (withoutUndo = false) => {
    try {
      if (samples !== openingSamples.current || (withoutUndo && pending?.samples !== samples))
        throw new Error(
          'Samples changed while Processing was open. Close and reopen it before applying.',
        );
      if (!valid || !selected.size || !hasOperations)
        throw new Error('Choose samples and enable at least one valid cleanup operation.');
      const action =
        withoutUndo && pending
          ? pending.action
          : buildCleanupAction(state, instrument, [...selected], options);
      const next =
        action.type === 'BATCH_EDIT'
          ? action.payload.reduce(appReducer, state)
          : appReducer(state, action);
      if (!withoutUndo && !canRetainUndoSnapshot(state, next)) {
        setPending({ action, samples });
        return;
      }
      dispatch(action);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Cleanup failed.');
    }
  };
  return (
    <AccessibleDialog
      className="studio-dialog studio-processing-dialog"
      labelledBy="processing-title"
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <h2 id="processing-title">Processing</h2>
      <p>
        Apply cleanup to selected samples. Undo is available when the change fits the session
        history budget. Saved audio survives reload; Undo history resets.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <fieldset disabled={Boolean(pending)} style={{ border: 0, padding: 0 }}>
          <legend className="studio-visually-hidden">Cleanup selection and options</legend>
          <fieldset>
            <legend>Samples to process</legend>
            <Checkbox
              id="processing-select-all"
              labelText="Select all"
              checked={all}
              indeterminate={selected.size > 0 && !all}
              disabled={!loaded.length}
              onChange={(_event, { checked }) =>
                setSelected(new Set(checked ? loaded.map(({ index }) => index) : []))
              }
            />
            {loaded.map(({ sample, index }) => (
              <Checkbox
                key={index}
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
            id="processing-trim"
            labelText="Trim silence"
            checked={options.trim}
            onChange={(_event, { checked }) => setOptions({ ...options, trim: checked })}
          />
          <div style={{ display: 'grid', gap: '1rem', marginBlock: '1rem' }}>
            {numericControls.map(([key, label, min, max]) => (
              <NumberInput
                key={key}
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
            id="processing-dc"
            labelText="Remove DC offset"
            checked={options.removeDc}
            onChange={(_event, { checked }) => setOptions({ ...options, removeDc: checked })}
          />
        </fieldset>
        <p>
          Trim keeps the pre-roll before the first signal in either channel. Entirely quiet clips
          keep their length. DC removal runs last and can shift fade endpoint levels.
        </p>
        {pending && (
          <div role="alert">
            <p>
              This change is too large to undo in this session. Apply only if you accept losing Undo
              for this change.
            </p>
            <Button type="button" onClick={() => apply(true)}>
              Apply without Undo
            </Button>
            <Button type="button" kind="secondary" onClick={() => setPending(null)}>
              Back to cleanup
            </Button>
          </div>
        )}
        {!hasOperations && <p>Enable at least one cleanup operation.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="studio-utility-actions">
          <Button
            style={{
              color: 'var(--studio-text)',
              backgroundColor: 'var(--studio-panel)',
              border: '1px solid var(--studio-text)',
            }}
            type="submit"
            disabled={!selected.size || !valid || !hasOperations || Boolean(pending)}
          >
            Apply cleanup
          </Button>
          <Button
            style={{
              color: 'var(--studio-text)',
              backgroundColor: 'var(--studio-panel)',
              border: '1px solid var(--studio-text)',
            }}
            type="button"
            kind="secondary"
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
