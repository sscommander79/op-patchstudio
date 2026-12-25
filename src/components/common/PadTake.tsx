import type { DrumSample } from '../../context/AppContext';
import { capital, namedPad } from '../../utils/drumLayout';
import { usedUnseenText } from '../../utils/drumPlaces';
import { onPadsNow, padConflict, padSound, type PadDestination } from '../../utils/drumPads';

/** Where a take of a drum kit goes, and what is decided about the sound that is there now. */
export function PadTake({
  destination,
  pads,
  playedNote,
  shared,
  disabled,
  onDecide,
}: {
  destination: PadDestination;
  pads: readonly DrumSample[];
  /** The note that was played for it, as the user knows it. */
  playedNote: string;
  /** Another take in review is meant for the same pad. */
  shared: boolean;
  disabled: boolean;
  onDecide: (replace: boolean) => void;
}) {
  const { padIndex } = destination,
    sound = padSound(pads, padIndex),
    conflict = padConflict(onPadsNow(destination, pads), pads);
  return (
    <div className="studio-pad-take" data-pad-take={padIndex + 1}>
      <p>
        <strong>{capital(namedPad(padIndex))}</strong>, recorded from {playedNote}.{' '}
        {!sound && (usedUnseenText(pads, padIndex) ?? 'The pad is empty.')}
      </p>
      {sound && (
        <>
          <label>
            <input
              type="checkbox"
              disabled={disabled}
              checked={!conflict}
              onChange={(event) => onDecide(event.target.checked)}
            />{' '}
            Replace “{sound.name}” on {namedPad(padIndex)}
          </label>
          <p>
            {conflict === 'changed'
              ? 'The sound on this pad has changed since this was decided. Choose Replace, or do not select this take.'
              : conflict
                ? 'The pad has a sound. Choose Replace, or do not select this take.'
                : 'The replaced sound stays in the project without a pad.'}
          </p>
        </>
      )}
      {shared && <p>Another take in review is meant for this pad too. Select only one of them.</p>}
    </div>
  );
}
