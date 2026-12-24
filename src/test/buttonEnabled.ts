import { expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

/**
 * Waits until the button with exactly this text is available, and then checks it by its role. A
 * search by role takes long in a large dialog, and waiting repeats it on every change, so on a busy
 * machine the search itself could use up the time.
 */
export async function buttonEnabled(text: string, timeout = 60_000) {
  await waitFor(
    () =>
      expect(
        [...document.querySelectorAll('button')].some(
          (button) => button.textContent === text && !button.matches(':disabled'),
        ),
        `“${text}” is available`,
      ).toBe(true),
    { timeout },
  );
  expect(screen.getByRole('button', { name: text })).toBeEnabled();
}
