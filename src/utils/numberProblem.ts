export interface NumberRange {
  min: number;
  max: number;
  step: number;
}
/** Why this cannot be used, if so. With a step of 1 only whole numbers can. */
export function numberProblem(label: string, text: string, { min, max, step }: NumberRange) {
  const next = Number(text),
    whole = step === 1;
  return text.trim() && next >= min && next <= max && (!whole || Number.isInteger(next))
    ? undefined
    : `${label} must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}.`;
}
