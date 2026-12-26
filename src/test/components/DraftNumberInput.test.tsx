import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { DraftNumberInput } from '../../components/common/DraftNumberInput';
function Harness() {
  const [value, setValue] = useState(-12);
  return (
    <>
      <DraftNumberInput
        aria-label="Gain"
        min={-30}
        max={20}
        value={value}
        onValueChange={setValue}
      />
      <output>{value}</output>
      <button>Next</button>
    </>
  );
}
it('lets a negative value be retyped and never commits an empty value as zero', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByRole('spinbutton', { name: 'Gain' });
  await user.clear(input);
  expect(screen.getByRole('status')).toHaveTextContent('-12');
  await user.type(input, '-24');
  await user.tab();
  expect(input).toHaveValue(-24);
  expect(screen.getByRole('status')).toHaveTextContent('-24');
});
it('restores a cleared value and bounds an out-of-range typed value on blur', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByRole('spinbutton', { name: 'Gain' });
  await user.clear(input);
  await user.tab();
  expect(input).toHaveValue(-12);
  await user.clear(input);
  await user.type(input, '99');
  await user.tab();
  expect(input).toHaveValue(20);
});
it('stores a number once it is finished, not its first digits', async () => {
  const user = userEvent.setup(),
    stored = vi.fn();
  render(
    <DraftNumberInput aria-label="Note" min={0} max={127} value={60} onValueChange={stored} />,
  );
  const input = screen.getByRole('spinbutton', { name: 'Note' });
  await user.clear(input);
  await user.type(input, '12');
  expect(stored).not.toHaveBeenCalled();
  await user.type(input, '4');
  await user.keyboard('{Enter}');
  expect(stored.mock.calls).toEqual([[124]]);
  await user.tab();
  expect(stored).toHaveBeenCalledTimes(1);
});
it('the number that is there already is an answer too when it is typed again', async () => {
  const user = userEvent.setup(),
    answered = vi.fn();
  render(
    <DraftNumberInput aria-label="Note" min={0} max={127} value={60} onValueChange={answered} />,
  );
  const input = screen.getByRole('spinbutton', { name: 'Note' });
  await user.click(input);
  await user.tab();
  expect(answered).not.toHaveBeenCalled();
  await user.clear(input);
  await user.type(input, '60');
  await user.keyboard('{Enter}');
  await user.tab();
  expect(answered.mock.calls).toEqual([[60]]);
  // Over the selected digits: the field never had another content.
  answered.mockClear();
  input.focus();
  fireEvent.input(input, { target: { value: '60' } });
  await user.tab();
  expect(answered.mock.calls).toEqual([[60]]);
});
