import { useId, useState, type CSSProperties } from 'react';

/** How a field reports a number that cannot be used, and what it reported last. */
export interface FieldProblem {
  problem?: string;
  /** What was typed then, for a field that is shown again somewhere else. */
  typed?: string;
  /** Without a reason once the number can be used. */
  onProblem: (reason?: string, typed?: string) => void;
}
interface Props extends FieldProblem {
  label: string;
  inputLabel?: string;
  hint?: string;
  /** The last number that could be used. */
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  set: (value: number) => void;
  style?: CSSProperties;
}

/**
 * A number that is never changed for the user. One that cannot be used stays as it was typed, with
 * the reason, and it is up to the owner to do nothing with the field until it was corrected.
 */
export function StrictNumberField({
  label,
  inputLabel = label,
  hint,
  value,
  min,
  max,
  step,
  disabled,
  set,
  style,
  problem,
  typed: typedBefore,
  onProblem,
}: Props) {
  const [draft, setDraft] = useState(typedBefore ?? String(value)),
    hintId = useId(),
    typed = draft.trim() ? Number(draft) : undefined;
  // Another number than the typed one was set elsewhere. An empty field is no 0.
  if (!problem && typed !== value && draft !== String(value)) setDraft(String(value));
  const change = (text: string) => {
    setDraft(text);
    const next = Number(text),
      whole = step === 1;
    if (text.trim() && next >= min && next <= max && (!whole || Number.isInteger(next))) {
      onProblem();
      set(next);
    } else
      onProblem(`${label} must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}.`, text);
  };
  return (
    <label>
      {label}
      <input
        type="number"
        aria-label={inputLabel}
        aria-invalid={!!problem}
        aria-describedby={hint || problem ? hintId : undefined}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={draft}
        onChange={(event) => change(event.target.value)}
        style={style}
      />
      {(problem || hint) && (
        <small id={hintId} style={{ display: 'block' }}>
          {problem ?? hint}
        </small>
      )}
    </label>
  );
}
