import { useEffect, useRef } from 'react';
import { useAppContext, type DrumSample } from '../context/AppContext';
import { placeOf } from '../utils/drumPlaces';
import { windowClosedNotice } from '../utils/windowClosedNotice';

/**
 * The drum sound that a window was opened for, until the window closes. Files can arrive meanwhile, so
 * the sound is looked for again each time: `save` changes it where it is when that is reduced, or the
 * project tells that it is gone.
 * Another project closes the window, since nothing that is set in it was meant for the new sounds.
 */
export function useOpenedSound(isOpen: boolean, index: number, onClose: () => void) {
  const { state, dispatch } = useAppContext();
  const { drumSamples, projectGeneration, notifications } = state;
  const now = { sound: drumSamples[index] as DrumSample | undefined, index, projectGeneration };
  const opened = useRef<typeof now | null>(null);
  if (!isOpen) opened.current = null;
  else opened.current ??= now;
  const { sound, index: was, projectGeneration: project } = opened.current ?? now,
    place = placeOf(drumSamples, sound, was);
  const close = useRef(onClose);
  close.current = onClose;
  const replaced = project !== projectGeneration,
    // By a save from another window that came after the project.
    isTold = notifications.some(({ id }) => id === windowClosedNotice(projectGeneration).id);
  useEffect(() => {
    if (!replaced) return;
    close.current();
    if (!isTold)
      dispatch({ type: 'ADD_NOTIFICATION', payload: windowClosedNotice(projectGeneration) });
  }, [replaced, isTold, projectGeneration, dispatch]);
  const save = (updates: Partial<DrumSample>) =>
    dispatch({
      type: 'UPDATE_DRUM_SAMPLE',
      payload: { index: was, updates, expected: sound },
      projectGeneration: project,
    });
  const saveForAll = (updates: Partial<DrumSample>) =>
    dispatch({
      type: 'UPDATE_ALL_DRUM_SAMPLES',
      payload: updates,
      projectGeneration: project,
    });
  return { sound: place >= 0 ? drumSamples[place] : sound, save, saveForAll };
}
