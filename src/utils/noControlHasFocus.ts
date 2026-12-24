/**
 * Whether nothing would be lost by moving the focus: the control that had it is turned off or gone.
 * Safari gives a pressed button no focus. There it goes to the nearest thing around the button that
 * can have it, which is a part of the page and not a control.
 */
export function noControlHasFocus() {
  const focused = document.activeElement;
  return !focused || focused === document.body || focused.matches(':disabled, [tabindex="-1"]');
}
