import { useState, type InputHTMLAttributes } from 'react';
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max'> & {
  value: number;
  min: number;
  max: number;
  onValueChange: (value: number) => void;
};
/**
 * A number is stored when it is finished: when the field is left, or with Enter. Until then the one from
 * before counts, not what the first digits mean: 128 is not 12 on the way. What is stored stays bounded.
 */
export function DraftNumberInput({
  value,
  min,
  max,
  onValueChange,
  onBlur,
  onKeyDown,
  ...props
}: Props) {
  /** What is being typed, until it is finished. */
  const [draft, setDraft] = useState<string>();
  const finish = (text = draft) => {
    if (text === undefined) return;
    setDraft(undefined);
    const typed = Number(text);
    if (!text.trim() || !Number.isFinite(typed)) return;
    // Also the one that is there already: it can be only a suggestion, and this is the answer.
    onValueChange(Math.max(min, Math.min(max, typed)));
  };
  return (
    <input
      {...props}
      type="number"
      min={min}
      max={max}
      value={draft ?? String(value)}
      // The browser tells of the same digits typed again, and React then has no change to report.
      onInput={({ currentTarget: input }) => {
        if (input === input.ownerDocument.activeElement) setDraft(input.value);
      }}
      onChange={({ currentTarget: input }) => {
        // Nobody is typing in a field without the focus, so nothing more comes.
        if (input === input.ownerDocument.activeElement) setDraft(input.value);
        else finish(input.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') finish();
        onKeyDown?.(event);
      }}
      onBlur={(event) => {
        finish();
        onBlur?.(event);
      }}
    />
  );
}
