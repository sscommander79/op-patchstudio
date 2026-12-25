import type { ReactNode } from 'react';
import { KitLayoutFields, KitOrderChoice } from './KitLayoutFields';
import { StrictNumberField, type FieldProblem } from './StrictNumberField';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { capital, namedPad, type PadLayout } from '../../utils/drumLayout';
import {
  DRUM_PADS,
  isPlayed,
  padList,
  padSubject,
  type DrumRunRow,
  type PadDecision,
} from '../../utils/drumPads';

/** What was asked of one note and pad, told as "pad 3, D2 (MIDI 38)". */
interface Told {
  key: string;
  text: string;
}
interface Props {
  /** Whether each pad gets the note of its sound, and which note that is. */
  layout: PadLayout;
  onInOrder: (inOrder: boolean) => void;
  onPadNote: (padIndex: number, note: number) => void;
  onLeaveOut: (padIndex: number, out: boolean) => void;
  onStandardNotes: () => void;
  /** The name of the sound that is on a pad now. */
  soundOn: (padIndex: number) => string | undefined;
  noteName?: (note: number) => string;
  firstNote: number;
  firstPad: number;
  count: number;
  onFirstNote: (note: number) => void;
  onFirstPad: (padIndex: number) => void;
  onCount: (count: number) => void;
  /** What is wrong with the number in a field, by its label. */
  field: (label: string) => FieldProblem;
  rows: readonly DrumRunRow[];
  /** Why nothing can be put on some of these pads, which are not played either. */
  unseen: readonly string[];
  /** Why this cannot be recorded, if so. */
  problem?: string;
  /** Start was pressed all the same. */
  refused: boolean;
  /** The same answer for all pads shown that have a sound. */
  onDecide: (choice: PadDecision['choice']) => void;
  describeNote: (note: number) => string;
  timing: string;
  /** The fields and explanations of the times, which are the same for every instrument. */
  holdField: ReactNode;
  timingFields: ReactNode;
  stopWhenFaded: boolean;
  onStopWhenFaded: (on: boolean) => void;
  running: boolean;
  blocked: boolean;
  onStart: () => void;
  onStop: () => void;
  retries: Array<Told & { onRetry: () => void }>;
  silent: Told[];
  /** Nothing at all was heard in the run that left these silent notes. */
  allSilent: boolean;
  onSilentAgain: () => void;
  missing: Told[];
  onMissing: () => void;
}

const actionText: Record<DrumRunRow['action'], (name: string) => string> = {
  record: () => 'empty',
  replace: (name) => `“${name}” is replaced`,
  keep: (name) => `“${name}” is kept, nothing is recorded`,
  undecided: (name) => `“${name}” is there now`,
  unseen: () => 'used by a sound that is shown elsewhere, nothing is recorded',
};
const again = (notes: Told[], kind: 'silent' | 'missing') =>
  notes.length === 1 ? `the ${kind} note` : `the ${notes.length} ${kind} notes`;

/** Choosing the notes and pads of a drum kit, recording them, and what is left to do after that. */
export function DrumKitCapture({
  rows,
  unseen,
  problem,
  refused,
  onDecide,
  describeNote,
  running,
  blocked,
  retries,
  silent,
  missing,
  ...props
}: Props) {
  const taken = rows.filter(({ sound }) => sound),
    kept = rows.filter(({ action }) => action === 'keep'),
    played = rows.filter(({ action }) => isPlayed(action)).length,
    all = (choice: PadDecision['choice']) => taken.every(({ action }) => action === choice),
    indices = (some: readonly DrumRunRow[]) => some.map(({ padIndex }) => padIndex),
    { layout } = props,
    { inOrder } = layout,
    told = ({ action, sound }: DrumRunRow) => actionText[action](sound?.name ?? ''),
    unavailable = running || blocked;
  return (
    <section className="studio-kit-capture" aria-label="Record the kit">
      <h4>3. Record</h4>
      <p>
        Each note is played on your instrument in turn and recorded for its own pad. A note that
        stays silent leaves its pad as it is, and the recording goes on with the next one.
      </p>
      <KitOrderChoice inOrder={inOrder} disabled={running} onChange={props.onInOrder} />
      <div className="studio-guided-fields">
        {inOrder && (
          <>
            <StrictNumberField
              label="First note"
              {...props.field('First note')}
              step={1}
              hint={describeNote(props.firstNote)}
              value={props.firstNote}
              min={0}
              max={127}
              disabled={running}
              set={props.onFirstNote}
            />
            <StrictNumberField
              label="Number of pads"
              {...props.field('Number of pads')}
              step={1}
              hint="one note for each pad"
              value={props.count}
              min={1}
              max={DRUM_PADS}
              disabled={running}
              set={props.onCount}
            />
            <StrictNumberField
              label="First pad"
              {...props.field('First pad')}
              step={1}
              hint="the pad for the first note"
              value={props.firstPad + 1}
              min={1}
              max={DRUM_PADS}
              disabled={running}
              set={(pad) => props.onFirstPad(pad - 1)}
            />
          </>
        )}
        {props.holdField}
      </div>
      {!inOrder && (
        <KitLayoutFields
          layout={layout}
          rows={rows}
          soundOn={props.soundOn}
          noteName={props.noteName}
          actionText={told}
          field={props.field}
          disabled={running}
          onNote={props.onPadNote}
          onLeaveOut={props.onLeaveOut}
          onStandardNotes={props.onStandardNotes}
        />
      )}
      {inOrder && rows.length > 0 && (
        <ul className="studio-kit-map" aria-label="Notes and pads">
          {rows.map((row) => (
            <li key={row.padIndex} data-kit-action={row.action}>
              <strong>{capital(namedPad(row.padIndex))}</strong>, {describeNote(row.note)}:{' '}
              {told(row)}
            </li>
          ))}
        </ul>
      )}
      {taken.length > 0 && (
        <fieldset className="studio-kit-occupied" disabled={running}>
          <legend>
            {taken.length === 1 ? 'A pad already has a sound' : 'Some pads already have sounds'}
          </legend>
          <p>
            What happens to the sound{taken.length === 1 ? '' : 's'} on {padList(indices(taken))}?
          </p>
          <label>
            <input
              type="radio"
              name="kit-occupied"
              checked={all('keep')}
              onChange={() => onDecide('keep')}
            />{' '}
            Keep {taken.length === 1 ? 'it' : 'them'} and skip{' '}
            {taken.length === 1 ? 'its note' : 'their notes'}
          </label>
          <label>
            <input
              type="radio"
              name="kit-occupied"
              checked={all('replace')}
              onChange={() => onDecide('replace')}
            />{' '}
            Replace {taken.length === 1 ? 'it' : 'them'} with the new recording
            {taken.length === 1 ? '' : 's'}
          </label>
          <p>
            Nothing is replaced before you add the takes, and you can still change this for each
            take. A replaced sound stays in the project without a pad.
          </p>
        </fieldset>
      )}
      {/* One place for the reason, which is announced once Start was pressed. */}
      {problem ? (
        refused ? (
          <p role="alert">{problem}</p>
        ) : (
          <p data-studio-range-summary>{problem}</p>
        )
      ) : (
        <p data-studio-range-summary>
          Records {played} {played === 1 ? 'note' : 'notes'}.{' '}
          {kept.length > 0 &&
            `${padSubject(indices(kept))} ${kept.length === 1 ? 'keeps its sound and is' : 'keep their sounds and are'} not recorded. `}
          {!inOrder &&
            layout.leftOut.length > 0 &&
            `${padSubject(layout.leftOut)} ${layout.leftOut.length === 1 ? 'is' : 'are'} left out. `}
          {props.timing}
        </p>
      )}
      {unseen.map((text) => (
        <p key={text} data-kit-unseen>
          {text}
        </p>
      ))}
      <details>
        <summary>Optional timing details</summary>
        <label className="studio-guided-confirm">
          <input
            type="checkbox"
            checked={props.stopWhenFaded}
            disabled={running}
            onChange={(event) => props.onStopWhenFaded(event.target.checked)}
          />
          Stop when the sound fades
        </label>
        <p>
          {props.stopWhenFaded
            ? 'Each note waits until the input is quiet, and its take ends once the sound has faded. Release tail is the longest it waits for that.'
            : 'Every take lasts exactly the hold duration and the release tail, whether or not the sound has ended.'}
        </p>
        <div className="studio-guided-fields">{props.timingFields}</div>
      </details>
      <div className="studio-action-row">
        <button
          type="button"
          data-kit-start
          onKeyDown={ignoreHeldEnter}
          onClick={props.onStart}
          disabled={unavailable}
          className={running ? undefined : 'studio-button-primary'}
        >
          Start automatic recording
        </button>
        <button
          type="button"
          data-kit-stop
          onKeyDown={ignoreHeldEnter}
          onClick={props.onStop}
          disabled={!running}
          className={running ? 'studio-button-primary' : undefined}
        >
          Stop automatic recording
        </button>
        {retries.map(({ key, text, onRetry }) => (
          <button
            key={key}
            type="button"
            onKeyDown={ignoreHeldEnter}
            onClick={onRetry}
            disabled={unavailable}
          >
            Retry {text}
          </button>
        ))}
      </div>
      <p>
        Stop ends the note being played and keeps the takes that already finished. The note in
        progress is not kept.
      </p>
      {retries.length > 0 && (
        <p>
          A take that came back with a problem can be retried on its own. The first take stays in
          review until a retry comes back clean.
        </p>
      )}
      {silent.length > 0 && (
        <section aria-label="Silent notes">
          <h4>Notes that stayed silent</h4>
          <p>
            Nothing was heard for {silent.map(({ text }) => text).join('; ')}.{' '}
            {silent.length === 1 ? 'Its pad stays' : 'Their pads stay'} as{' '}
            {silent.length === 1 ? 'it is' : 'they are'}. This is fine when your instrument has no
            sound on {silent.length === 1 ? 'this note' : 'these notes'}.
          </p>
          {props.allSilent && (
            <p>
              No note was heard at all. Check the MIDI channel,{' '}
              {inOrder ? 'the first note' : 'the notes of the pads'} and the audio input, and play a
              test note.
            </p>
          )}
          <div className="studio-action-row">
            <button
              type="button"
              onKeyDown={ignoreHeldEnter}
              onClick={props.onSilentAgain}
              disabled={unavailable}
            >
              Record {again(silent, 'silent')} again
            </button>
          </div>
        </section>
      )}
      {missing.length > 0 && (
        <section aria-label="Unfinished notes">
          <h4>Finish the missing notes</h4>
          <p>
            The recording ended before {missing.map(({ text }) => text).join('; ')}. If something
            went wrong, fix that first. Then record {missing.length === 1 ? 'it' : 'them'} with the
            current times.
          </p>
          <div className="studio-action-row">
            <button
              type="button"
              onKeyDown={ignoreHeldEnter}
              onClick={props.onMissing}
              disabled={unavailable}
            >
              Record {again(missing, 'missing')}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
