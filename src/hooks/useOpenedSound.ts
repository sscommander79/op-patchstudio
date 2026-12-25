import { useEffect, useRef } from 'react';
import { useAppContext, type DrumSample } from '../context/AppContext';
import { placeOf } from '../utils/drumPlaces';

/**
 * The drum sound that a window was opened for, until the window closes. Files can arrive meanwhile, so
 * the sound is looked for again each time: `save` changes it where it is now, or tells that it is gone.
 * Another project closes the window, since nothing that is set in it was meant for the new sounds.
 */
export function useOpenedSound(isOpen: boolean, index: number, onClose: () => void) {
  const { state, dispatch } = useAppContext();
  const { drumSamples, projectGeneration } = state;
  const now = { sound: drumSamples[index] as DrumSample | undefined, index, projectGeneration };
  const opened = useRef<typeof now | null>(null);
  if (!isOpen) opened.current = null;
  else opened.current ??= now;
  const { sound, index: was, projectGeneration: project } = opened.current ?? now,
    place = placeOf(drumSamples, sound, was);
  const close = useRef(onClose);
  close.current = onClose;
  const replaced = project !== projectGeneration;
  useEffect(() => {
    if (!replaced) return;
    close.current();
    dispatch({
      type: 'ADD_NOTIFICATION',
      payload: {
        id: crypto.randomUUID(),
        type: 'info',
        title: 'window closed',
        message: 'Another project was opened. Nothing from the open window was saved.',
      },
    });
  }, [replaced, dispatch]);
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
