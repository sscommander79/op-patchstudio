import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { soundCorrections } from '../../audio/recording/soundRunCorrections';
import { isInTopDialog } from '../../hooks/useOwnedDialog';
import {
  heardAndSent,
  heardCause,
  sharedDifferences,
  wrongKey,
  wrongKeysText,
  type Correction,
} from '../../utils/heardNoteCorrection';
import { savedNoteLabel, type SavedSound } from '../../utils/savedSoundCorrection';
import { noControlHasFocus } from '../../utils/noControlHasFocus';
import { HeardNote, SharedNotes } from './HeardNotes';

/**
 * The notes of a saved sound that do not sound like their keys, as the review of the recorder shows
 * them. A correction changes the preset in the library, and nothing else.
 */
export function SavedSoundNotes({
  run,
  index,
  sound,
  disabled,
}: {
  /** The summary that the sound is in, and its place there. */
  run: number;
  index: number;
  sound: SavedSound;
  disabled: boolean;
}) {
  const { busy, last } = useSyncExternalStore(soundCorrections.subscribe, soundCorrections.get),
    result = last[sound.presetId],
    [shared] = sharedDifferences(sound.takes),
    wrong = sound.takes.filter(wrongKey),
    // What was corrected stays, so that the new key can be read.
    corrected = sound.takes.filter(
      (take) => !wrongKey(take) && take.rootNote !== take.sentNote && heardAndSent(take),
    ),
    shown = [...wrong, ...corrected].sort((a, b) => a.rootNote - b.rootNote),
    unheard = sound.takes.filter(({ comparison }) => !comparison).length;
  const boxRef = useRef<HTMLDivElement>(null),
    resultRef = useRef<HTMLParagraphElement>(null),
    askedRef = useRef<Correction | undefined>(undefined);
  useLayoutEffect(() => {
    const asked = askedRef.current;
    if (busy || !asked) return;
    askedRef.current = undefined;
    // The button that was pressed was turned off meanwhile, or has gone.
    if (!noControlHasFocus() || !isInTopDialog(boxRef.current)) return;
    const take =
      'take' in asked
        ? [...(boxRef.current?.querySelectorAll<HTMLElement>('[data-saved-take]') ?? [])].find(
            ({ dataset }) => dataset.savedTake === asked.take,
          )
        : undefined;
    (
      take?.querySelector<HTMLElement>('[data-corrected-take], button:enabled') ??
      resultRef.current ??
      boxRef.current
    )?.focus();
  }, [busy]);
  if (!shown.length && !shared && !unheard && !result) return null;
  const correct = (of: Correction) => {
      askedRef.current = of;
      void soundCorrections.correct(run, index, sound, of);
    },
    refusedAt = (matches: (of: Correction) => boolean) =>
      result?.refused !== undefined && !result.final && matches(result.of)
        ? result.refused
        : undefined;
  // The preset is another one by now, so nothing that is said here would be about it.
  if (result?.refused !== undefined && result.final)
    return (
      <div ref={boxRef} tabIndex={-1} className="studio-heard-notes">
        <p ref={resultRef} tabIndex={-1} role="alert">
          {result.refused}
        </p>
      </div>
    );
  return (
    <div ref={boxRef} tabIndex={-1}>
      {(shared || wrong.length > 0) && (
        <div
          className="studio-heard-notes"
          role="group"
          aria-label={`Notes that differ in ${sound.name}`}
        >
          {shared && (
            <SharedNotes
              shared={shared}
              disabled={disabled || busy}
              refusal={refusedAt((of) => 'run' in of)}
              onMove={() => correct({ run: shared.run })}
            />
          )}
          <p>
            {!shared && <strong>{wrongKeysText(wrong.length)} </strong>}
            {heardCause}
          </p>
        </div>
      )}
      {result && 'run' in result.of && result.refused === undefined && (
        <p ref={resultRef} tabIndex={-1} role="status">
          {result.moved}
        </p>
      )}
      {shown.map((take) => (
        <div
          key={take.id}
          role="group"
          aria-label={`Recording ${take.name}`}
          data-saved-take={take.id}
        >
          <HeardNote
            take={take}
            confirmed
            noteLabel={savedNoteLabel(sound)}
            disabled={disabled || busy}
            refusal={refusedAt((of) => 'take' in of && of.take === take.id)}
            onUse={() => correct({ take: take.id })}
          />
        </div>
      ))}
      {unheard > 0 && (
        <p>
          The recording ended before{' '}
          {unheard === 1 ? '1 recording was' : `${unheard} recordings were`} listened to. Play the
          preset to hear whether {unheard === 1 ? 'it is' : 'they are'} on the right{' '}
          {unheard === 1 ? 'key' : 'keys'}.
        </p>
      )}
    </div>
  );
}
