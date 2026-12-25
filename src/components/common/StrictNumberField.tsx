import { useId, useRef, useState, type CSSProperties } from 'react';
import { numberProblem, type NumberRange } from '../../utils/numberProblem';

/** How a field reports a number that cannot be used, and what it reported last. */
export interface FieldProblem {
  problem?: string;
  /** What was typed then, for a field that is shown again somewhere else. */
  typed?: string;
  /** Without a reason once the number can be used. */
  onProblem: (reason?: string, typed?: string) => void;
}
interface Props extends FieldProblem, NumberRange {
  label: string;
  /** What is shown for it where the rest of the label is next to it already. */
  shownLabel?: string;
  inputLabel?: string;
  hint?: string;
  /** The last number that could be used. */
  value: number;
  disabled: boolean;
  set: (value: number) => void;
  style?: CSSProperties;
}

/**
 * A number that is never changed for the user. One that cannot be used stays as it was typed, with
 * the reason, and it is up to the owner to do nothing with the field until it was corrected. The
 * number from before the typing is kept then, and not what the first digits meant on the way.
 */
export function StrictNumberField({
  label,
  shownLabel = label,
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
    /** The number that was there when the typing began. */
    before = useRef<number | undefined>(undefined),
    typed = draft.trim() ? Number(draft) : undefined;
  // Another number than the typed one was set elsewhere. An empty field is no 0.
  if (typedBefore === undefined && typed !== value && draft !== String(value))
    setDraft(String(value));
  const change = (text: string) => {
    setDraft(text);
    const reason = numberProblem(label, text, { min, max, step });
    onProblem(reason, reason && text);
    if (!reason) set(Number(text));
    else if (before.current !== undefined && before.current !== value) set(before.current);
  };
  return (
    <label>
      {shownLabel}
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
        onFocus={() => (before.current = value)}
        onBlur={() => (before.current = undefined)}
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
