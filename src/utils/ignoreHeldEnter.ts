import type { KeyboardEvent } from 'react';

/**
 * For `onKeyDown`: a held Enter repeats, and each repeat presses the focused button or submits
 * the form again. Only the first press counts. Space needs nothing: it presses on release.
 */
export function ignoreHeldEnter(event: KeyboardEvent) {
  if (event.key === 'Enter' && event.repeat) event.preventDefault();
}
