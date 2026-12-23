import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { UndoLossWarning } from '../../components/common/UndoLossWarning';
import { useOwnedDialog } from '../../hooks/useOwnedDialog';
import { undoWarning } from '../fixtures/undoLossQuestion';

/** Laid out like the import dialog: an area disabled as a whole, the question, then Cancel. */
function Dialog({ question }: { question: boolean }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useOwnedDialog({ active: true, dialogRef, onClose: () => {} });
  return (
    <>
      <button>Page before</button>
      <div ref={dialogRef} role="dialog" aria-label="Dialog" tabIndex={-1}>
        <fieldset disabled={question}>
          <button>First</button>
          <select aria-label="Choice" />
        </fieldset>
        {question && <UndoLossWarning backLabel="Back" onConfirm={() => {}} onBack={() => {}} />}
        <button>Cancel</button>
        <fieldset disabled={question}>
          <button>Last</button>
        </fieldset>
      </div>
      <button>Page after</button>
    </>
  );
}
const button = (name: string) => screen.getByRole('button', { name });
afterEach(cleanup);

describe('focus in a dialog with a disabled area', () => {
  it('goes round only what can be focused, forwards and backwards', async () => {
    const user = userEvent.setup();
    render(<Dialog question />);
    await waitFor(() => expect(undoWarning()).toHaveFocus());
    const names = ['Apply without Undo', 'Back', 'Cancel'];
    for (const name of [...names, ...names]) {
      await user.tab();
      expect(button(name)).toHaveFocus();
    }
    for (const name of ['Back', 'Apply without Undo', 'Cancel', 'Back']) {
      await user.tab({ shift: true });
      expect(button(name)).toHaveFocus();
    }
  });

  it('goes back from the warning to the end of the dialog, not to the page', async () => {
    const user = userEvent.setup();
    render(<Dialog question />);
    await waitFor(() => expect(undoWarning()).toHaveFocus());
    await user.tab({ shift: true });
    expect(button('Cancel')).toHaveFocus();
  });

  it('keeps its loop when nothing is disabled', async () => {
    const user = userEvent.setup();
    render(<Dialog question={false} />);
    await waitFor(() => expect(button('First')).toHaveFocus());
    await user.tab({ shift: true });
    expect(button('Last')).toHaveFocus();
    await user.tab();
    expect(button('First')).toHaveFocus();
  });
});
