/**
 * Corrections in the summary of a run. They are kept here because one goes on when the recorder is
 * closed meanwhile, and the summary has to know the result when it is opened again.
 */
import { movedText, sharedDifferences, type Correction } from '../../utils/heardNoteCorrection';
import { correctSavedSound, type SavedSound } from '../../utils/savedSoundCorrection';
import { createStore } from '../../utils/store';
import { refreshLibrary, severalSounds } from './severalSounds';

export interface SoundCorrections {
  /** One is being saved. Another one waits for its result, which it would have to start from. */
  busy: boolean;
  /** What came of the last correction of a preset, by the id of the preset. */
  last: Readonly<
    Record<
      string,
      | { of: Correction; moved?: string; refused?: undefined }
      /** `final`: the preset is not the one that was saved any more, so nothing can be corrected. */
      | { of: Correction; refused: string; final: boolean }
    >
  >;
}
const store = createStore<SoundCorrections>({ busy: false, last: {} });

/** Corrects a sound in the summary `run`, at the place `index`. Does nothing while one is saved. */
async function correct(
  run: number,
  index: number,
  sound: SavedSound,
  of: Correction,
  noteLabel: (note: number) => string,
) {
  if (store.get().busy) return;
  const { presetId, takes } = sound,
    shared =
      'run' in of
        ? sharedDifferences(takes).find((difference) => difference.run === of.run)
        : undefined,
    end = (result: SoundCorrections['last'][string]) =>
      store.set(({ last }) => ({ busy: false, last: { ...last, [presetId]: result } }));
  store.set((now) => ({ ...now, busy: true }));
  try {
    const outcome = await correctSavedSound(sound, of, noteLabel);
    if (outcome.status === 'refused') {
      const { reason, message } = outcome;
      end({ of, refused: message, final: reason === 'changed' || reason === 'deleted' });
      return;
    }
    severalSounds.changeSaved(run, index, (saved) =>
      saved.status === 'saved' ? { ...saved, correctable: outcome.sound } : saved,
    );
    end({ of, moved: shared && movedText(shared.moving.length, shared.semitones) });
    refreshLibrary();
  } catch (reason) {
    end({ of, refused: reason instanceof Error ? reason.message : String(reason), final: false });
  }
}
export const soundCorrections = { get: store.get, subscribe: store.subscribe, correct };
