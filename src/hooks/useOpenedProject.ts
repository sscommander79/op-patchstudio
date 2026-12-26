import { useEffect, useRef } from 'react';
import {
  useAppContext,
  type AppAction,
  type DrumSample,
  type MultisampleFile,
} from '../context/AppContext';
import { placeOf } from '../utils/drumPlaces';
import { windowClosedNotice } from '../utils/windowClosedNotice';

/**
 * The project that a window or a question was opened in, until it closes. What is chosen there is sent
 * with it, so that no other project takes it. Another project closes it, with a notice.
 */
export function useOpenedProject(isOpen: boolean, onClose: () => void) {
  const { state, dispatch } = useAppContext();
  const { projectGeneration = 0, notifications } = state;
  const opened = useRef<number | null>(null);
  if (!isOpen) opened.current = null;
  else opened.current ??= projectGeneration;
  const project = opened.current ?? projectGeneration;
  const close = useRef(onClose);
  close.current = onClose;
  const replaced = project !== projectGeneration,
    // By a yes that came after the project.
    isTold =
      replaced && notifications.some(({ id }) => id === windowClosedNotice(projectGeneration).id);
  useEffect(() => {
    if (!replaced) return;
    close.current();
    if (!isTold)
      dispatch({ type: 'ADD_NOTIFICATION', payload: windowClosedNotice(projectGeneration) });
  }, [replaced, isTold, projectGeneration, dispatch]);
  return project;
}

type Sounds = { drum: DrumSample; multisample: MultisampleFile };

/**
 * The sound of a kit or an instrument that a window was opened for, until the window closes. Files can
 * arrive meanwhile, so the sound is looked for again each time: `save` changes it where it is when that
 * is reduced, or the project tells that it is gone.
 */
export function useOpenedSound<Instrument extends keyof Sounds = 'drum'>(
  isOpen: boolean,
  index: number,
  onClose: () => void,
  instrument: Instrument = 'drum' as Instrument,
) {
  type Sound = Sounds[Instrument];
  const { state, dispatch } = useAppContext();
  const inKit = instrument === 'drum',
    sounds = (inKit ? state.drumSamples : state.multisampleFiles) as Sound[],
    project = useOpenedProject(isOpen, onClose);
  const now = { sound: sounds[index] as Sound | undefined, index };
  const opened = useRef<typeof now | null>(null);
  if (!isOpen) opened.current = null;
  else opened.current ??= now;
  const { sound, index: was } = opened.current ?? now,
    place = placeOf(sounds, sound, was);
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
