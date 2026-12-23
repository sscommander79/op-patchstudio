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

describe('a press that crosses the moment in which the button starts to accept', () => {
  const back = () => screen.getByRole('button', { name: 'Back' });
  const press = (target: Element, pointerType = 'mouse') =>
    fireEvent.pointerDown(target, { pointerType, button: 0 });
  const release = (target: Element) => fireEvent.pointerUp(target, { button: 0 });
  const click = () => fireEvent.click(button(), { detail: 1 });
  const goodClick = () => {
    press(button());
    release(button());
    click();
  };

  it.each(['mouse', 'touch'])('does not count when it began before (%s)', async (pointerType) => {
    press(button(), pointerType);
    await aMoment();
    release(button());
    // After a touch, browsers send these for old pages. They are not a new press.
    fireEvent.mouseDown(button());
    fireEvent.mouseUp(button());
    click();
    expect(onConfirm).not.toHaveBeenCalled();
    goodClick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('does not count when Space went down before and comes up after', async () => {
    const user = userEvent.setup();
    act(() => button().focus());
    await user.keyboard('[Space>]');
    await aMoment();
    await user.keyboard('[/Space]');
    expect(onConfirm).not.toHaveBeenCalled();
    await user.keyboard('[Space]');
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('does not count when Space went down on another control', async () => {
    const user = userEvent.setup();
    act(() => back().focus());
    await user.keyboard('[Space>]');
    await aMoment();
    act(() => button().focus());
    await user.keyboard('[/Space]');
    expect(onConfirm).not.toHaveBeenCalled();
    await user.keyboard('[Space]');
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void]>([
    ['key', () => fireEvent.keyUp(button(), { key: ' ' })],
    ['pointer', () => release(button())],
  ])('does not count when the %s went down before the question was there', async (_n, letGo) => {
    await aMoment();
    letGo();
    fireEvent.click(button());
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => button().click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('does not count when it began elsewhere and ends on the button', async () => {
    await aMoment();
    press(back());
    release(button());
    click();
    expect(onConfirm).not.toHaveBeenCalled();
    goodClick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void]>([
    ['moved away', () => release(document.body)],
    ['turned into scrolling', () => fireEvent.pointerCancel(button())],
  ])('leaves nothing behind when it %s', async (_name, end) => {
    press(button());
    end();
    await aMoment();
    // A screen reader sends no press before its click.
    act(() => button().click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    press(button());
    end();
    goodClick();
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('leaves nothing behind when a finger slid off, which ends on the button without a click', async () => {
    press(button(), 'touch');
    release(button());
    await aMoment();
    act(() => button().click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing behind when focus moved away from a held Space', async () => {
    const user = userEvent.setup();
    act(() => button().focus());
    await user.keyboard('[Space>]');
    act(() => undoWarning().focus());
    await user.keyboard('[/Space]');
    await aMoment();
    act(() => button().click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('ignores Enter before and takes a new one after, also when the first was held', async () => {
    const user = userEvent.setup();
    act(() => button().focus());
    await user.keyboard('[Enter>]');
    expect(onConfirm).not.toHaveBeenCalled();
    await aMoment();
    expect(fireEvent.keyDown(button(), { key: 'Enter', repeat: true })).toBe(false);
    await user.keyboard('[/Enter]');
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => button().click());
    await user.keyboard('[Enter]');
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('is not disturbed by other keys or by the other mouse button', async () => {
    // The context menu may swallow the release of that button.
    await userEvent.setup().pointer({ keys: '[MouseRight>]', target: button() });
    await aMoment();
    fireEvent.keyDown(button(), { key: 'Shift' });
    fireEvent.keyUp(button(), { key: 'Shift' });
    act(() => button().click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('is still refused when another key comes up while it is held', async () => {
    press(button());
    await aMoment();
    fireEvent.keyDown(button(), { key: 'Shift' });
    fireEvent.keyUp(button(), { key: 'Shift' });
    release(button());
    click();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
