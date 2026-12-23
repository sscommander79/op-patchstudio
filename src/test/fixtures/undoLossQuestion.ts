import { screen, waitFor } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';

/** The warning itself, which takes the focus when the question opens. */
export const undoWarning = () =>
  screen.getByText(/^This change is too large to keep in Undo\. Applying it clears all Undo/);

/** Answers yes the way a person can: the button accepts a press only after a moment. */
export async function applyWithoutUndo(user: UserEvent) {
  const confirm = screen.getByRole('button', { name: 'Apply without Undo' });
  await waitFor(() => expect(confirm).not.toHaveAttribute('aria-disabled'));
  await user.click(confirm);
}
