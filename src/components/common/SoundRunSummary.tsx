import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type {
  MultiSoundOutcome,
  SoundNote,
  SoundOutcome,
} from '../../audio/recording/multiSoundRun';
import {
  listWithUnsaved,
  severalSounds,
  type SoundRunSummary as Summary,
} from '../../audio/recording/severalSounds';
import { tooMany } from '../../audio/recording/soundList';
import { SOUND_PLAN_LIMITS } from '../../audio/recording/soundPlan';
import { isInTopDialog, useInTopDialog } from '../../hooks/useOwnedDialog';
import { useSeveralSounds } from '../../hooks/useSeveralSounds';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { noControlHasFocus } from '../../utils/noControlHasFocus';
import { openAdvanced } from '../../utils/openAdvanced';
import { savedNoteLabel } from '../../utils/savedSoundCorrection';
import { SavedSoundNotes } from './SavedSoundNotes';

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;
const isSaved = ({ status }: SoundOutcome) => status === 'saved';

function headingText({ sounds }: MultiSoundOutcome) {
  const saved = sounds.filter(isSaved).length;
  if (saved === sounds.length)
    return `${saved === 2 ? 'Both' : `All ${saved}`} sounds are saved in the Library`;
  return `${saved || 'None'} of ${sounds.length} sounds ${saved === 1 ? 'is' : 'are'} saved in the Library`;
}
/** Why the run ended before its last sound, or why something went wrong while it was ending. */
function reasonsText(outcome: MultiSoundOutcome): string[] {
  switch (outcome.status) {
    case 'completed':
    case 'refused':
      return [];
    case 'failed':
      return [outcome.failure.message];
    case 'stopped':
      return [
        {
          user: 'The recording was stopped.',
          hidden: 'The recording stopped because this window or tab was hidden.',
          left: 'The recording stopped because the page was left.',
        }[outcome.reason],
        ...(outcome.failure ? [outcome.failure.message] : []),
      ];
  }
}

/** Notes with the same reason are told together. */
function byReason(notes: readonly SoundNote[]) {
  const reasons = new Map<string, number[]>();
  for (const { note, messages } of notes)
    if (messages.length) {
      const reason = messages.join(' ');
      reasons.set(reason, [...(reasons.get(reason) ?? []), note]);
    }
  return [...reasons];
}
function NotesList({
  label,
  notes,
  noteLabel,
}: {
  label: string;
  notes: readonly SoundNote[];
  noteLabel: (note: number) => string;
}) {
  const reasons = byReason(notes);
  if (!reasons.length) return null;
  return (
    <>
      {reasons.map(([reason, some]) => (
        <p key={reason}>
          {label} {some.map(noteLabel).join(', ')}: {reason}
        </p>
      ))}
    </>
  );
}
function SoundResult({
  sound,
  noteLabel,
}: {
  sound: SoundOutcome;
  noteLabel: (note: number) => string;
}) {
  switch (sound.status) {
    case 'not-started':
      return <p>Not started.</p>;
    case 'unfinished':
      return (
        <p>
          Not finished. {sound.playedNotes} of {count(sound.totalNotes, 'note')}{' '}
          {sound.playedNotes === 1 ? 'was' : 'were'} recorded, and nothing of this sound was saved.
        </p>
      );
    case 'skipped':
      return (
        <>
          <p>Not saved, because none of its notes could be used.</p>
          <NotesList label="Left out" notes={sound.omitted} noteLabel={noteLabel} />
        </>
      );
    case 'saved':
      return (
        <>
          <p>
            Saved as “{sound.savedName}” with {count(sound.notes.length, 'note')}.
            {sound.savedName !== sound.name && ` “${sound.name}” was in the Library already.`}
          </p>
          <NotesList label="Left out" notes={sound.omitted} noteLabel={noteLabel} />
          <NotesList label="Good to know about" notes={sound.notes} noteLabel={noteLabel} />
          {sound.remark && <p data-sound-remark>{sound.remark}</p>}
        </>
      );
  }
}

interface Props {
  noteLabel: (note: number) => string;
  /** Something is above the recorder, so nobody sees this. */
  covered: boolean;
  /** The list is on the screen as well, or would be once several sounds are chosen. */
  hasList: boolean;
  disabled: boolean;
  onOpenLibrary: () => void;
}
/** What came of the last run. It stays until it is closed, also when the recorder was closed. */
export function SoundRunSummary({ noteLabel, covered, ...props }: Props) {
  const { summary, running } = useSeveralSounds(),
    shown = running ? undefined : summary,
    headingRef = useRef<HTMLHeadingElement>(null),
    resultRef = useRef<HTMLParagraphElement>(null),
    shownRef = useRef(shown?.id),
    cameBehindRef = useRef(false),
    // Behind a dialog nobody hears the result or gets to it, so both wait until that has gone.
    inTop = useInTopDialog(resultRef),
    result = shown
      ? [
          `${headingText(shown.outcome)}.`,
          ...reasonsText(shown.outcome).filter((reason) => reason !== shown.reasonTold),
        ].join(' ')
      : '',
    [told, setTold] = useState('');
  if (inTop && told !== result) setTold(result);
  useEffect(() => {
    if (shown && !covered) severalSounds.stuckNoteSeen();
  }, [covered, shown]);
  useLayoutEffect(() => {
    const isNew = !!shown && shown.id !== shownRef.current;
    if (!isInTopDialog(resultRef.current)) {
      cameBehindRef.current = isNew;
      return;
    }
    const cameBehind = cameBehindRef.current;
    cameBehindRef.current = false;
    shownRef.current = summary?.id;
    // The button that had the focus went with the run, or the dialog above gave the focus back just
    // now. Otherwise the user is at something else.
    if (isNew && (cameBehind || noControlHasFocus())) headingRef.current?.focus();
  }, [inTop, shown, summary]);
  return (
    <>
      <p ref={resultRef} className="studio-sounds-told" aria-live="polite" data-sounds-result>
        {told}
      </p>
      {shown && (
        <ShownSummary headingRef={headingRef} summary={shown} noteLabel={noteLabel} {...props} />
      )}
    </>
  );
}
function ShownSummary({
  summary: { id, outcome },
  headingRef,
  noteLabel,
  hasList,
  disabled,
  onOpenLibrary,
}: Omit<Props, 'covered'> & {
  summary: Summary;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { sounds, stuckNote } = outcome,
    missing = sounds.filter((sound) => !isSaved(sound)).length;
  const now = useSeveralSounds(),
    [refused, setRefused] = useState(false),
    // Looked at again on every change, so it goes when there is room.
    over = refused ? tooMany(listWithUnsaved(now)) : 0,
    { mostSounds } = SOUND_PLAN_LIMITS;
  if (refused && !over) setRefused(false);
  return (
    <section className="studio-sounds-summary" aria-label="Result of the last recording">
      <h3 ref={headingRef} tabIndex={-1}>
        {headingText(outcome)}
      </h3>
      {reasonsText(outcome).map((reason) => (
        <p key={reason}>{reason}</p>
      ))}
      {stuckNote && (
        <p role="alert">
          <strong>{stuckNote}</strong>
        </p>
      )}
      <ol>
        {sounds.map((sound, index) => (
          <li key={index} data-sound-status={sound.status}>
            <h4>{sound.name}</h4>
            <SoundResult
              sound={sound}
              // Of a preset it tells the notes as they are written in it.
              noteLabel={sound.status === 'saved' ? savedNoteLabel(sound.correctable) : noteLabel}
            />
            {sound.status === 'saved' && (
              <SavedSoundNotes
                run={id}
                index={index}
                sound={sound.correctable}
                disabled={disabled}
              />
            )}
          </li>
        ))}
      </ol>
      {hasList && missing > 0 && (
        <p>
          {missing < SOUND_PLAN_LIMITS.fewestSounds
            ? 'A recording of several sounds needs at least two. Put another one next to this one in the list, or record it alone as one sound.'
            : 'Put right what went wrong first. Then you can record these sounds again.'}
        </p>
      )}
      {hasList && over > 0 && (
        <p role="alert">
          The list can hold at most {mostSounds} sounds, and with the {count(missing, 'sound')} of
          this recording it would have {mostSounds + over}. Nothing was changed. Remove{' '}
          {count(over, 'sound')} that you have added or changed since then, and try again.
          {!now.chosen && ' The list is under Advanced when you choose “Several sounds”.'}
        </p>
      )}
      <div className="studio-action-row">
        {hasList && missing > 0 && (
          <button
            type="button"
            disabled={disabled}
            onKeyDown={ignoreHeldEnter}
            onClick={({ currentTarget }) => {
              const done = flushSync(severalSounds.listUnsaved);
              setRefused(!done);
              if (done) openAdvanced(currentTarget, '[data-sound-field="0:name"] input');
            }}
          >
            Put {count(missing, 'sound')} that {missing === 1 ? 'was' : 'were'} not saved back into
            the list
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onKeyDown={ignoreHeldEnter}
          onClick={onOpenLibrary}
        >
          Open the Library
        </button>
        <button
          type="button"
          disabled={disabled}
          onKeyDown={ignoreHeldEnter}
          onClick={({ currentTarget }) => {
            // This button goes as well.
            currentTarget
              .closest('[role="dialog"]')
              ?.querySelector<HTMLElement>('[data-studio-automatic-panel]')
              ?.focus();
            severalSounds.closeSummary();
          }}
        >
          Close this summary
        </button>
      </div>
    </section>
  );
}
