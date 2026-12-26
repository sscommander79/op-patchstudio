import type { DrumSample } from '../../context/AppContext';
import { capital, padName } from '../../utils/drumLayout';
import { replaceBlockedText } from '../../utils/drumPlaces';
import { onPadsNow, padConflict, padSound, type PadDestination } from '../../utils/drumPads';

/** Where a recording of a drum kit goes, and what is decided about the sound that is there now. */
export function PadTake({
  id,
  whyNot,
  destination,
  pads,
  together,
  playedNote,
  shared,
  disabled,
  open,
  onDecide,
}: {
  /** Of what is said about the pad. */
  id: string;
  /** Why the pad cannot get a recording now, if that is known already. */
  whyNot?: string;
  destination: PadDestination;
  pads: readonly DrumSample[];
  /** The pads of all recordings that are ticked. */
  together: readonly number[];
  /** The note that was played for it, as the user knows it. */
  playedNote: string;
  /** Another recording is meant for the same pad. */
  shared: boolean;
  disabled: boolean;
  /** Shows it also when there is nothing to decide. */
  open: boolean;
  onDecide: (replace: boolean) => void;
}) {
  const { padIndex } = destination,
    sound = padSound(pads, padIndex),
    unseen = replaceBlockedText(pads, destination, together),
    conflict = padConflict(onPadsNow(destination, pads), pads, together);
  return (
    <div
      className="studio-pad-take"
      data-pad-take={padIndex + 1}
      hidden={!open && !sound && !whyNot && !unseen && !shared}
    >
      <p id={id}>
        <strong>{capital(padName(destination))}</strong>, recorded from {playedNote}.{' '}
        {whyNot ?? unseen ?? (!sound && 'The pad is empty.')}
      </p>
      {sound && (
        <>
          <label>
            <input
              type="checkbox"
              disabled={disabled || !!unseen}
              checked={!conflict}
              onChange={(event) => onDecide(event.target.checked)}
            />{' '}
            Replace “{sound.name}” on {padName(destination)}
          </label>
          <p hidden={!!unseen}>
            {conflict === 'changed'
              ? 'The sound on this pad has changed since this was decided. Choose Replace, or take the tick off this recording.'
              : conflict
                ? 'The pad has a sound. Choose Replace, or take the tick off this recording.'
                : 'The replaced sound stays in the project without a pad.'}
          </p>
        </>
      )}
      {shared && <p>Another recording is meant for this pad too. Tick only one of them.</p>}
    </div>
  );
}
