import type { ReactNode } from 'react';
import { DraftNumberInput } from './DraftNumberInput';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import {
  DRUM_PADS,
  padList,
  replaceSounds,
  type DrumRunRow,
  type OccupiedPads,
} from '../../utils/drumPads';

/** What was asked of one note and pad, told as "pad 3, D2 (MIDI 38)". */
interface Told {
  key: string;
  text: string;
}
interface Props {
  firstNote: number;
  firstPad: number;
  count: number;
  onFirstNote: (note: number) => void;
  onFirstPad: (padIndex: number) => void;
  onCount: (count: number) => void;
  rows: readonly DrumRunRow[];
  /** Why this cannot be recorded, if so. */
  problem?: string;
  /** Start was pressed all the same. */
  refused: boolean;
  occupied?: OccupiedPads;
  onOccupied: (choice: OccupiedPads) => void;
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
};
const again = (notes: Told[], kind: 'silent' | 'missing') =>
  notes.length === 1 ? `the ${kind} note` : `the ${notes.length} ${kind} notes`;

/** Choosing the notes and pads of a drum kit, recording them, and what is left to do after that. */
export function DrumKitCapture({
  rows,
  problem,
  refused,
  occupied,
  onOccupied,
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
    played = rows.length - kept.length,
    decided = !rows.some(({ action }) => action === 'undecided'),
    pads = (some: readonly DrumRunRow[]) => padList(some.map(({ padIndex }) => padIndex)),
    unavailable = running || blocked;
  return (
    <section className="studio-kit-capture" aria-label="Record the kit">
      <h4>3. Record</h4>
      <p>
        Each note is played on your instrument in turn and recorded for its own pad. A note that
        stays silent leaves its pad as it is, and the recording goes on with the next one.
      </p>
      <div className="studio-guided-fields">
        <KitNumber
          label="First note"
          hint={describeNote(props.firstNote)}
          value={props.firstNote}
          min={0}
          max={127}
          disabled={running}
          set={props.onFirstNote}
        />
        <KitNumber
          label="Number of pads"
          hint="one note for each pad"
          value={props.count}
          min={1}
          max={DRUM_PADS}
          disabled={running}
          set={props.onCount}
        />
        <KitNumber
          label="First pad"
          hint="the pad for the first note"
          value={props.firstPad + 1}
          min={1}
          max={DRUM_PADS}
          disabled={running}
          set={(pad) => props.onFirstPad(pad - 1)}
        />
        {props.holdField}
      </div>
      {rows.length > 0 && (
        <ul className="studio-kit-map" aria-label="Notes and pads">
          {rows.map(({ note, padIndex, sound, action }) => (
            <li key={padIndex} data-kit-action={action}>
              <strong>Pad {padIndex + 1}</strong>, {describeNote(note)}:{' '}
              {actionText[action](sound?.name ?? '')}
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
            What happens to the sound{taken.length === 1 ? '' : 's'} on {pads(taken)}?
          </p>
          <label>
            <input
              type="radio"
              name="kit-occupied"
              checked={decided && occupied?.choice === 'keep'}
              onChange={() => onOccupied({ choice: 'keep' })}
            />{' '}
            Keep {taken.length === 1 ? 'it' : 'them'} and skip{' '}
            {taken.length === 1 ? 'its note' : 'their notes'}
          </label>
          <label>
            <input
              type="radio"
              name="kit-occupied"
              checked={decided && occupied?.choice === 'replace'}
              onChange={() => onOccupied(replaceSounds(rows))}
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
            `${pads(kept)[0].toUpperCase()}${pads(kept).slice(1)} ${kept.length === 1 ? 'keeps its sound and is' : 'keep their sounds and are'} not recorded. `}
          {props.timing}
        </p>
      )}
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
              No note was heard at all. Check the MIDI channel, the first note and the audio input,
              and play a test note.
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

function KitNumber({
  label,
  hint,
  set,
  ...input
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  set: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <DraftNumberInput aria-label={label} step={1} onValueChange={set} {...input} />
      <small>{hint}</small>
    </label>
  );
}
