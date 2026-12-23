import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoLossWarning } from '../../components/common/UndoLossWarning';
import { undoWarning } from '../fixtures/undoLossQuestion';

const onConfirm = vi.fn();
const onBack = vi.fn();
const button = () => screen.getByRole('button', { name: 'Apply without Undo' });
const aMoment = () => act(() => new Promise((resolve) => setTimeout(resolve, 550)));
beforeEach(() => {
  render(<UndoLossWarning backLabel="Back" onConfirm={onConfirm} onBack={onBack} />);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the question asked before Undo is lost', () => {
  it('gives the focus to the warning, for both ways a dialog can choose it', () => {
    expect(undoWarning()).toHaveFocus();
    expect(document.querySelectorAll('[data-initial-focus="true"]')).toHaveLength(1);
    expect(undoWarning()).toHaveAttribute('data-initial-focus', 'true');
    expect(button()).toHaveAccessibleDescription(undoWarning().textContent!);
  });

  it.each([0, 1, 2])('ignores a press right after it appeared (click count %i)', async (detail) => {
    fireEvent.click(button(), { detail });
    expect(onConfirm).not.toHaveBeenCalled();
    await aMoment();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('ignores a press made in time but handled late, after a busy page', async () => {
    const early = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    await aMoment();
    fireEvent(button(), early);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('ignores the tail of a slow double-click that began elsewhere', async () => {
    await aMoment();
    fireEvent.click(button(), { detail: 2 });
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(button(), { detail: 1 });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('accepts a second, impatient click when the first one here came too early', async () => {
    fireEvent.click(button(), { detail: 1 });
    await aMoment();
    fireEvent.click(button(), { detail: 2 });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('can be reached with Tab at once, and answered with Enter, Space or a screen reader', async () => {
    const user = userEvent.setup();
    await user.tab();
    expect(button()).toHaveFocus();
    await aMoment();
    await user.keyboard('{Enter}');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.keyboard(' ');
    expect(onConfirm).toHaveBeenCalledTimes(2);
    // Screen readers press a button without any key or pointer event.
    act(() => button().click());
    expect(onConfirm).toHaveBeenCalledTimes(3);
  });

  it('counts a held Enter as one press, on either button', async () => {
    await aMoment();
    for (const name of ['Apply without Undo', 'Back']) {
      const target = screen.getByRole('button', { name });
      // `false` means that the default action, pressing the button, was prevented.
      expect(fireEvent.keyDown(target, { key: 'Enter' })).toBe(true);
      expect(fireEvent.keyDown(target, { key: 'Enter', repeat: true })).toBe(false);
    }
  });
});
