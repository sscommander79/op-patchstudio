import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  it.each([
    [false, 'Page after', 'First'],
    [true, 'Page before', 'Last'],
  ])(
    'comes back when Safari leaves out the buttons at the end (backwards: %s)',
    async (shiftKey, outside, end) => {
      render(<Dialog question={false} />);
      await waitFor(() => expect(button('First')).toHaveFocus());
      const choice = screen.getByLabelText('Choice');
      act(() => choice.focus());
      fireEvent.keyDown(choice, { key: 'Tab', shiftKey });
      // What that browser does then.
      act(() => button(outside).focus());
      await waitFor(() => expect(button(end)).toHaveFocus());
    },
  );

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

/** An import starts on the page, a window is opened meanwhile, and the import asks above it. */
function Over({
  asks,
  left = true,
  start,
}: {
  asks: boolean;
  left?: boolean;
  start?: 'disabled' | 'hidden';
}) {
  const page = useRef<HTMLHeadingElement>(null),
    opener = useRef<HTMLButtonElement>(null),
    open = useRef<HTMLDivElement>(null),
    above = useRef<HTMLDivElement>(null),
    focusAfter = useRef<HTMLElement | null>(null);
  useOwnedDialog({ active: true, dialogRef: open, onClose: () => {} });
  useOwnedDialog({
    active: asks,
    dialogRef: above,
    onClose: () => {},
    returnFocus: opener.current,
    focusAfter,
  });
  return (
    <>
      <h1 ref={page} tabIndex={-1}>
        Kit
      </h1>
      <button ref={opener}>Import</button>
      <div ref={open} role="dialog" aria-label="Trim" tabIndex={-1}>
        <button>Play</button>
        <div hidden={start === 'hidden'}>
          {left && <input aria-label="Start" disabled={start === 'disabled'} />}
        </div>
      </div>
      {asks && (
        <div ref={above} role="dialog" aria-label="Import audio" tabIndex={-1}>
          <button onClick={() => (focusAfter.current = page.current)}>Add</button>
        </div>
      )}
    </>
  );
}
describe('focus after a dialog above another one', () => {
  it.each([
    ['where it was in that one', {}, () => screen.getByLabelText('Start')],
    ['at its beginning when that is gone', { left: false }, () => button('Play')],
    ['at its beginning when that is disabled', { start: 'disabled' }, () => button('Play')],
    ['at its beginning when that is hidden', { start: 'hidden' }, () => button('Play')],
  ] as const)('goes into the one that is still open, %s', async (_, now, place) => {
    const user = userEvent.setup();
    const { rerender } = render(<Over asks={false} />);
    await waitFor(() => expect(button('Play')).toHaveFocus());
    await user.click(screen.getByLabelText('Start'));
    rerender(<Over asks />);
    await waitFor(() => expect(button('Add')).toHaveFocus());
    await user.click(button('Add'));
    rerender(<Over asks={false} {...now} />);
    await waitFor(() => expect(place()).toHaveFocus());
  });
});
