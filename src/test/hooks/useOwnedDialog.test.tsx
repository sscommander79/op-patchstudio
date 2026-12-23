import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { UndoLossWarning } from '../../components/common/UndoLossWarning';
import { useOwnedDialog } from '../../hooks/useOwnedDialog';
import { undoAgreement, undoWarning } from '../fixtures/undoLossQuestion';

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
    const goRound = async (stops: (() => HTMLElement)[]) => {
      for (const stop of [...stops, ...stops]) {
        await user.tab();
        expect(stop()).toHaveFocus();
      }
      for (const stop of [...stops.slice(0, -1).reverse(), stops.at(-1)!]) {
        await user.tab({ shift: true });
        expect(stop()).toHaveFocus();
      }
    };
    const [apply, back, cancel] = ['Apply without Undo', 'Back', 'Cancel'].map(
      (name) => () => button(name),
    );
    // The answer that is still disabled is no stop; it becomes one with the tick.
    await goRound([undoAgreement, back, cancel]);
    await user.click(undoAgreement());
    act(() => cancel().focus());
    await goRound([undoAgreement, apply, back, cancel]);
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
