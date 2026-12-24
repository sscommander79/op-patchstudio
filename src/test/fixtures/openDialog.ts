import { expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

/**
 * A dialog that is ready for the keyboard. It is in the document a moment before `useOwnedDialog`
 * listens for keys, and it takes the focus only after that.
 */
export async function findOpenDialog(name?: string | RegExp) {
  const dialog = await screen.findByRole('dialog', { name });
  await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
  return dialog;
}
