import { useRef } from 'react';
import { useAppContext, type DrumSample } from '../context/AppContext';
import { placeOf } from '../utils/drumPlaces';

/**
 * The drum sound that a window was opened for, until the window closes. Files can arrive meanwhile, so
 * the sound is looked for again each time: `save` changes it where it is now, or tells that it is gone.
 */
export function useOpenedSound(isOpen: boolean, index: number) {
  const { state, dispatch } = useAppContext();
  const { drumSamples } = state;
  const opened = useRef<{ sound: DrumSample | undefined; index: number } | null>(null);
  const now = { sound: drumSamples[index] as DrumSample | undefined, index };
  if (!isOpen) opened.current = null;
  else opened.current ??= now;
  const { sound, index: was } = opened.current ?? now,
    place = placeOf(drumSamples, sound, was);
  const save = (updates: Partial<DrumSample>) =>
    dispatch(
      place >= 0
        ? { type: 'UPDATE_DRUM_SAMPLE', payload: { index: place, updates } }
        : {
            type: 'ADD_NOTIFICATION',
            payload: {
              id: crypto.randomUUID(),
              type: 'error',
              title: 'changes not saved',
              message: `“${sound?.name}” is no longer in the kit. Nothing was changed.`,
            },
          },
    );
  return { sound: place >= 0 ? drumSamples[place] : sound, save };
}
