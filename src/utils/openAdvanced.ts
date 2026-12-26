/** Leads to a setting, and opens the closed line that it is behind. */
export function openAdvanced(from: Element | null | undefined, setting?: string) {
  const window = from?.closest('[role="dialog"]') ?? document,
    control = setting ? window.querySelector<HTMLElement>(setting) : null,
    section =
      control?.closest('details') ??
      (control ? null : window.querySelector<HTMLDetailsElement>('details[data-advanced]'));
  if (section) section.open = true;
  (control ?? section?.querySelector('summary'))?.focus();
}
