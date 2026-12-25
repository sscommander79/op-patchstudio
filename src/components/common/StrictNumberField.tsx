import { useId, useState, type CSSProperties } from 'react';
import { numberProblem, type NumberRange } from '../../utils/numberProblem';

/** How a field reports a number that cannot be used, and what it reported last. */
export interface FieldProblem {
  problem?: string;
  /** What was typed then, for a field that is shown again somewhere else. */
  typed?: string;
  /** Without a reason once the number can be used. */
  onProblem: (reason?: string, typed?: string) => void;
}
/** What stands below a field. As a function it is about the number that is in it. */
export type FieldHint = string | ((value: number) => string | undefined);
interface Props extends FieldProblem, NumberRange {
  label: string;
  /** What is shown for it where the rest of the label is next to it already. */
  shownLabel?: string;
  inputLabel?: string;
  hint?: FieldHint;
  /** The last number that could be used. */
  value: number;
  disabled: boolean;
  set: (value: number) => void;
  style?: CSSProperties;
}

/**
 * A number that is never changed for the user. One that cannot be used stays as it was typed, with
 * the reason, and it is up to the owner to do nothing with the field until it was corrected. The
 * owner gets a number once it is finished: when the field is left, as every button does that is
 * pressed, or with Enter. Until then it keeps the one from before, not what the first digits mean.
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
  /** What is being typed, until it is finished. */
  const [draft, setDraft] = useState<string | undefined>(),
    hintId = useId(),
    shown = draft ?? typedBefore ?? String(value),
    // An empty field is no 0.
    number = shown.trim() ? Number(shown) : undefined,
    told = problem ?? (typeof hint === 'function' ? hint(number ?? value) : hint),
    problemWith = (text: string) => numberProblem(label, text, { min, max, step });
  const finish = (text = draft) => {
    if (text === undefined) return;
    // The owner has one that cannot be used, as it was typed.
    setDraft(undefined);
    if (!problemWith(text) && Number(text) !== value) set(Number(text));
  };
  const change = (input: HTMLInputElement) => {
    const text = input.value,
      reason = problemWith(text);
    onProblem(reason, reason && text);
    // Nobody is typing in a field without the focus, so nothing more comes.
    if (input === input.ownerDocument.activeElement) setDraft(text);
    else finish(text);
  };
  return (
    <label>
      {shownLabel}
      <input
        type="number"
        aria-label={inputLabel}
        aria-invalid={!!problem}
        aria-describedby={told ? hintId : undefined}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={shown}
        onChange={(event) => change(event.currentTarget)}
        onBlur={() => finish()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish();
        }}
        style={style}
      />
      {told && (
        <small id={hintId} style={{ display: 'block' }}>
          {told}
        </small>
      )}
    </label>
  );
}
