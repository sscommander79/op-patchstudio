import {
  distanceText,
  heardAndSent,
  wrongKey,
  wrongKeyText,
  type SentTake,
  type SharedDifference,
} from '../../utils/heardNoteCorrection';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';

/** Takes that all sound the same distance from what was sent, and the button that corrects them. */
export function SharedNotes({
  shared,
  of,
  disabled,
  refusal,
  onMove,
}: {
  shared: SharedDifference;
  /** Their notes, when there are takes of other runs to tell them from. */
  of?: string;
  disabled: boolean;
  refusal?: string;
  onMove: () => void;
}) {
  return (
    <div>
      <p>
        <strong>
          The recordings
          {of && ` for ${of}`} sound {distanceText(shared.semitones)} than the notes that were sent.
        </strong>{' '}
        This was heard clearly in {shared.sure} recordings.{' '}
        {shared.unanswered > 0 &&
          `${shared.unanswered} other recording${shared.unanswered === 1 ? ' has' : 's have'} no clear note. The button moves ${shared.unanswered === 1 ? 'it' : 'them'} too, because the same instrument played ${shared.unanswered === 1 ? 'it' : 'them'}. `}
        {shared.staying > 0 &&
          `${shared.staying} recording${shared.staying === 1 ? ' stays on the key' : 's stay on the keys'} you chose. `}
      </p>
      <button
        type="button"
        className="studio-button-primary"
        disabled={disabled}
        onKeyDown={ignoreHeldEnter}
        onClick={onMove}
      >
        Move {shared.moving.length} recording{shared.moving.length === 1 ? '' : 's'}
        {of && ` for ${of}`} {distanceText(shared.semitones)}
      </button>
      {refusal && <p role="alert">{refusal}</p>}
    </div>
  );
}
/** The note that was sent for a take and the one it sounds like, when these differ. */
export function HeardNote({
  take,
  confirmed,
  noteLabel,
  disabled,
  refusal,
  onUse,
}: {
  take: SentTake;
  confirmed: boolean;
  noteLabel: (note: number) => string;
  disabled: boolean;
  refusal?: string;
  onUse: () => void;
}) {
  // Without a key, the question which key to assign already names the note that is heard.
  if (!confirmed)
    return refusal ? (
      <div className="studio-heard-note">
        <p role="alert">{refusal}</p>
      </div>
    ) : null;
  const wrong = wrongKey(take),
    heard = heardAndSent(take);
  if (wrong)
    return (
      <div className="studio-heard-note" data-wrong-note>
        <p>{wrongKeyText(wrong, take.rootNote, noteLabel)}</p>
        <button
          type="button"
          className="studio-button-secondary"
          disabled={disabled}
          onKeyDown={ignoreHeldEnter}
          onClick={onUse}
        >
          Move to {noteLabel(wrong.heardNote)}
        </button>
        {refusal && <p role="alert">{refusal}</p>}
      </div>
    );
  return heard?.semitones && heard.heardNote === take.rootNote ? (
    <p className="studio-heard-note" tabIndex={-1} data-corrected-take={take.id}>
      This recording is on {noteLabel(heard.heardNote)}, the note it sounds like.{' '}
      {noteLabel(heard.sentNote)} was sent.
    </p>
  ) : null;
}
