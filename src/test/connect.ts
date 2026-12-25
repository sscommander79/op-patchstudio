import { screen, waitFor, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { expect } from 'vitest';

const part = (selector: string) => within(document.querySelector<HTMLElement>(selector)!);

/** Asks for the sound and for MIDI, for recording that plays the notes itself. */
export const connectRoute = () =>
  part('[data-connection]').getByRole('button', { name: 'Connect' });
/** Turns the input for one sound on, or off when it is on. */
export const connectInput = () =>
  part('[data-one-sound]').getByRole('button', { name: /^(Connect|Disconnect|Try again)$/ });

/** Start of a recording that plays the notes itself, whether it is open yet or not. */
export const startAutomatic = () =>
  within(document.querySelector<HTMLElement>('[data-studio-automatic-panel]')!).getByRole(
    'button',
    { name: /Start recording$/ },
  );
/** Plays the test note and listens to it, which opens Start. */
export async function hearTestNote(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Play a test note' }));
  const listen = await screen.findByRole('button', { name: 'Listen to it' }, { timeout: 20_000 });
  await waitFor(() => expect(listen).toBeEnabled());
  await user.click(listen);
  const stop = screen.queryByRole('button', { name: 'Stop' });
  if (stop) await user.click(stop);
  await waitFor(() => expect(startAutomatic()).toHaveAccessibleName(/^This is the right sound/));
}
