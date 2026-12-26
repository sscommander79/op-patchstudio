import { sectionForAnalysis, type SampleSection } from '../../utils/sampleSection';
import { useEffect, useRef, useState, useMemo } from 'react';
import { suggestOriginalNote, type NoteEstimate } from '../../utils/noteSuggestion';
interface Props {
  audioBuffer: AudioBuffer;
  noteLabel: (note: number) => string;
  onConfirm: (note: number) => void;
  onChangeRequested?: () => void;
  disabled?: boolean;
  confirmedNote?: number;
  section?: SampleSection;
  suggestedNote?: number;
  /**
   * What another check of the same recording surely heard. It is proposed instead of a second opinion
   * of this one. While that check is `waiting`, nothing is proposed, and with `nothing` only the
   * picker is there, because the caller has another proposal.
   */
  heard?: number | 'waiting' | 'nothing';
  /** What was heard, in the words of the caller. Said instead of only naming the note. */
  heardText?: string;
  /** Takes the proposed key instead of `onConfirm`, for a caller that checks it first. */
  onAccept?: (note: number) => void;
  /**
   * For a list of files that gives every clear note its key by itself: told what this heard, or null
   * for no clear note. The row is then short, because the list says once what a key does.
   */
  onHeard?: (note: number | null) => void;
  targetNote?: number;
  pickerLabel?: string;
  pickerId?: string;
}
export function NoteSuggestion({
  audioBuffer,
  noteLabel,
  onConfirm,
  onChangeRequested,
  disabled = false,
  confirmedNote,
  section,
  suggestedNote,
  heard,
  heardText,
  onAccept,
  onHeard,
  targetNote,
  pickerLabel = 'Assign to key',
  pickerId,
}: Props) {
  const [choosing, setChoosing] = useState(false),
    [seenNote, setSeenNote] = useState(confirmedNote),
    [assignedHere, setAssignedHere] = useState<number>();
  if (seenNote !== confirmedNote) {
    setSeenNote(confirmedNote);
    // Something else gave the recording its key, so this picker is not waiting for one any more.
    if (confirmedNote !== undefined) setChoosing(false);
  }
  const input = useMemo(
    () => (section ? sectionForAnalysis(audioBuffer, section) : audioBuffer),
    [audioBuffer, section],
  );
  const [analysis, setAnalysis] = useState<{
    buffer: typeof input;
    result: NoteEstimate | null;
  } | null>(null);
  const tell = useRef(onHeard);
  tell.current = onHeard;
  const short = onHeard !== undefined;
  useEffect(() => {
    if (disabled || heard !== undefined) return;
    const controller = new AbortController();
    void suggestOriginalNote(input, controller.signal)
      .catch(() => null)
      .then((result) => {
        if (controller.signal.aborted) return;
        setAnalysis({ buffer: input, result });
        tell.current?.(result?.midiNote ?? null);
      });
    return () => controller.abort();
  }, [input, disabled, heard]);
  const analysed = analysis?.buffer === input,
    ready = heard === undefined ? analysed : heard !== 'waiting',
    heardNote =
      typeof heard === 'number'
        ? heard
        : // Only while nobody else has a proposal, or knows that there is none.
          heard === undefined && analysed
          ? analysis.result?.midiNote
          : undefined;
  const explicitTarget =
    Number.isInteger(targetNote) && targetNote! >= 0 && targetNote! <= 127 ? targetNote : undefined;
  const suggestion =
    explicitTarget ??
    heardNote ??
    (Number.isInteger(suggestedNote) && suggestedNote! >= 0 && suggestedNote! <= 127
      ? suggestedNote
      : undefined);
  const assigned = confirmedNote !== undefined && !choosing;
  const manual = choosing || (ready && suggestion === undefined && !assigned);
  const choose = () => {
    setChoosing(true);
    onChangeRequested?.();
  };
  const assign = (note: number) => {
    setAssignedHere(note);
    onConfirm(note);
    setChoosing(false);
  };
  return (
    <div
      className="studio-note-suggestion"
      style={{ flexBasis: '100%', padding: short ? '4px 0' : '12px 0' }}
    >
      {assigned ? (
        <>
          {/* A key that came from elsewhere, for many takes at once, is announced there. */}
          <p
            role={assignedHere === confirmedNote ? 'status' : undefined}
            style={{ margin: '0 0 8px' }}
          >
            Assigned to {noteLabel(confirmedNote)}
          </p>
          <button
            type="button"
            className="studio-button-secondary"
            disabled={disabled}
            onClick={choose}
          >
            Change
          </button>
        </>
      ) : manual ? (
        <>
          <p>
            {suggestion === undefined
              ? `${(heard === 'nothing' && heardText) || 'We couldn’t identify a clear note.'} Which key should play this recording?`
              : 'Which key should play this recording at its original pitch?'}
          </p>
          <label>
            Assign to key{' '}
            <select
              autoFocus={choosing}
              id={pickerId}
              aria-label={pickerLabel}
              disabled={disabled}
              value=""
              // A proposal that comes now does not take the picker away from someone who uses it.
              onFocus={() => setChoosing(true)}
              onChange={(event) => assign(Number(event.target.value))}
              style={{ minHeight: 44, maxWidth: '100%' }}
            >
              <option value="" disabled>
                Choose a key
              </option>
              {Array.from({ length: 128 }, (_, note) => (
                <option key={note} value={note}>
                  {noteLabel(note)}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : !ready ? (
        <>
          <p role={short ? undefined : 'status'}>Listening for the note played…</p>
          {short && (
            <button
              type="button"
              className="studio-button-secondary"
              disabled={disabled}
              onClick={choose}
            >
              Choose a key
            </button>
          )}
        </>
      ) : (
        <>
          <p role="status" style={{ margin: '0 0 12px' }}>
            {heardNote !== undefined && explicitTarget === undefined
              ? `${heardText ?? `This recording sounds like ${noteLabel(suggestion!)}.`} Assign it to the ${noteLabel(suggestion!)} key?`
              : `Your file or chosen destination suggests ${noteLabel(suggestion!)}. Assign it to the ${noteLabel(suggestion!)} key?`}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="studio-button-primary"
              disabled={disabled}
              onClick={() => (onAccept ?? assign)(suggestion!)}
            >
              Yes, assign to {noteLabel(suggestion!)}
            </button>
            <button
              type="button"
              className="studio-button-secondary"
              disabled={disabled}
              onClick={choose}
            >
              No, choose another key
            </button>
          </div>
        </>
      )}
      {!short && (
        <p style={{ margin: '12px 0 0', fontSize: '.85rem' }}>
          The recording plays at its original pitch on{' '}
          {assigned ? `the ${noteLabel(confirmedNote)} key` : 'the key you assign'}. Other keys play
          it higher or lower. Assigning a key doesn’t retune the recording.
        </p>
      )}
      {manual && !short && (
        <p style={{ margin: '8px 0 0', fontSize: '.85rem' }}>
          For an instrument that plays in tune, choose the note you hear in the recording.
        </p>
      )}
    </div>
  );
}
