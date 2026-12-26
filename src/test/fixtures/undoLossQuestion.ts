import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/** The warning itself, which takes the focus when the question opens. */
export const undoWarning = () =>
  screen.getByText(/^This change is too large to keep in Undo\. Applying it clears all Undo/);
/** What the person agrees to give up. Nothing can be applied while this is not ticked. */
export const undoAgreement = () =>
  screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Clear Undo history for this session',
  });

/** Answers yes the way a person does: agree first, then apply. */
export async function applyWithoutUndo(user: UserEvent) {
  await user.click(undoAgreement());
  await user.click(screen.getByRole('button', { name: 'Apply without Undo' }));
}
