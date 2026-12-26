import { useEffect, useRef } from 'react';
import {
  useAppContext,
  type AppAction,
  type DrumSample,
  type MultisampleFile,
} from '../context/AppContext';
import { placeOf } from '../utils/drumPlaces';
import { windowClosedNotice } from '../utils/windowClosedNotice';

type Sounds = { drum: DrumSample; multisample: MultisampleFile };

/**
 * The sound of a kit or an instrument that a window was opened for, until the window closes. Files can
 * arrive meanwhile, so the sound is looked for again each time: `save` changes it where it is when that
 * is reduced, or the project tells that it is gone.
 * Another project closes the window, since nothing that is set in it was meant for the new sounds.
 */
export function useOpenedSound<Instrument extends keyof Sounds = 'drum'>(
  isOpen: boolean,
  index: number,
  onClose: () => void,
  instrument: Instrument = 'drum' as Instrument,
) {
  type Sound = Sounds[Instrument];
  const { state, dispatch } = useAppContext();
  const { projectGeneration, notifications } = state,
    inKit = instrument === 'drum',
    sounds = (inKit ? state.drumSamples : state.multisampleFiles) as Sound[];
  const now = { sound: sounds[index] as Sound | undefined, index, projectGeneration };
  const opened = useRef<typeof now | null>(null);
  if (!isOpen) opened.current = null;
  else opened.current ??= now;
  const { sound, index: was, projectGeneration: project } = opened.current ?? now,
    place = placeOf(sounds, sound, was);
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
  // The type of the action and the kind of the sound are chosen by the same word.
  const save = (updates: Partial<Sound>) =>
    dispatch({
      type: inKit ? 'UPDATE_DRUM_SAMPLE' : 'UPDATE_MULTISAMPLE_FILE',
      payload: { index: was, updates, expected: sound },
      projectGeneration: project,
    } as AppAction);
  const saveForAll = (updates: Partial<Sound>) =>
    dispatch({
      type: inKit ? 'UPDATE_ALL_DRUM_SAMPLES' : 'UPDATE_ALL_MULTI_SAMPLES',
      payload: updates,
      projectGeneration: project,
    } as AppAction);
  return { sound: place >= 0 ? sounds[place] : sound, save, saveForAll };
}
