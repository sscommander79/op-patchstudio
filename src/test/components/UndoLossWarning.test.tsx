import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoLossWarning } from '../../components/common/UndoLossWarning';
import { undoAgreement, undoWarning } from '../fixtures/undoLossQuestion';

const onConfirm = vi.fn();
const onBack = vi.fn();
const button = () => screen.getByRole('button', { name: 'Apply without Undo' });
const back = () => screen.getByRole('button', { name: 'Back' });
const ask = () =>
  render(<UndoLossWarning backLabel="Back" onConfirm={onConfirm} onBack={onBack} />);
beforeEach(() => {
  ask();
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

  it('can be applied exactly while the box is ticked', async () => {
    const user = userEvent.setup();
    expect(undoAgreement()).not.toBeChecked();
    expect(button()).toBeDisabled();
    await user.click(undoAgreement());
    expect(button()).toBeEnabled();
    await user.click(undoAgreement());
    expect(button()).toBeDisabled();
    await user.click(button());
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(undoAgreement());
    await user.click(button());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('starts unticked every time', async () => {
    await userEvent.setup().click(undoAgreement());
    cleanup();
    ask();
    expect(undoAgreement()).not.toBeChecked();
    expect(button()).toBeDisabled();
  });

  it('can go back without ticking anything', async () => {
    await userEvent.setup().click(back());
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.each([0, 1, 2])('ignores a press right after it appeared (click count %i)', (detail) => {
    fireEvent.click(button(), { detail });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is never answered by a double-click, wherever it lands', async () => {
    const user = userEvent.setup();
    await user.dblClick(button());
    await user.dblClick(undoAgreement());
    expect(undoAgreement()).not.toBeChecked();
    // Only the second press of a double-click that opened the question.
    fireEvent.click(undoAgreement(), { detail: 2 });
    expect(undoAgreement()).toBeChecked();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('can be answered with the keyboard alone, or by a screen reader', async () => {
    const user = userEvent.setup();
    await user.tab();
    expect(undoAgreement()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onConfirm).not.toHaveBeenCalled();
    await user.keyboard(' ');
    expect(undoAgreement()).toBeChecked();
    await user.tab();
    expect(button()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.keyboard(' ');
    expect(onConfirm).toHaveBeenCalledTimes(2);
    // Screen readers press a button without any key or pointer event.
    act(() => button().click());
    expect(onConfirm).toHaveBeenCalledTimes(3);
  });

  it('counts a held Enter as one press, on every control', async () => {
    await userEvent.setup().click(undoAgreement());
    for (const target of [undoAgreement(), button(), back()]) {
      // `false` means that the default action, pressing the control, was prevented.
      expect(fireEvent.keyDown(target, { key: 'Enter' })).toBe(true);
      expect(fireEvent.keyDown(target, { key: 'Enter', repeat: true })).toBe(false);
    }
  });

  it('is not answered by a held Space, which at most ticks the box once', async () => {
    const user = userEvent.setup();
    await user.keyboard('[Space>5/]');
    expect(undoAgreement()).not.toBeChecked();
    act(() => undoAgreement().focus());
    await user.keyboard('[Space>5/]');
    expect(undoAgreement()).toBeChecked();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
