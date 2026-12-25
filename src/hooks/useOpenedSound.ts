import { useEffect, useRef } from 'react';
import { useAppContext, type DrumSample, type MultisampleFile } from '../context/AppContext';
import { placeOf } from '../utils/drumPlaces';

type Sounds = { drum: DrumSample; multisample: MultisampleFile };

/**
 * The sound of a kit or an instrument that a window was opened for, until the window closes. Files can arrive meanwhile, so
 * the sound is looked for again each time: `save` changes it where it is now, or tells that it is gone.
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
  const { projectGeneration } = state,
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
  const save = (updates: Partial<Sound>) =>
    dispatch(
      place >= 0
        ? {
            type: inKit ? 'UPDATE_DRUM_SAMPLE' : 'UPDATE_MULTISAMPLE_FILE',
            payload: { index: place, updates },
          }
        : {
            type: 'ADD_NOTIFICATION',
            payload: {
              id: crypto.randomUUID(),
              type: 'error',
              title: 'changes not saved',
              message: `“${sound?.name}” is no longer in the ${inKit ? 'kit' : 'instrument'}. Nothing was changed.`,
            },
          },
    );
  return { sound: place >= 0 ? sounds[place] : sound, save };
}
