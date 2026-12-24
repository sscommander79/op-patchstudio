import { useSyncExternalStore } from 'react';
import { severalSounds, type SeveralSounds } from '../audio/recording/severalSounds';

/** The list of sounds, the run that is going on and the last summary, wherever they are shown. */
export const useSeveralSounds = (): SeveralSounds =>
  useSyncExternalStore(severalSounds.subscribe, severalSounds.get);
