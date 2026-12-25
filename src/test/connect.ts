import { within } from '@testing-library/react';

const part = (selector: string) => within(document.querySelector<HTMLElement>(selector)!);

/** Asks for the sound and for MIDI, for recording that plays the notes itself. */
export const connectRoute = () =>
  part('[data-connection]').getByRole('button', { name: 'Connect' });
/** Turns the input for one sound on, or off when it is on. */
export const connectInput = () =>
  part('[data-one-sound]').getByRole('button', { name: /^(Connect|Disconnect|Try again)$/ });
