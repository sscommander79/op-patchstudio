import type { ReactNode } from 'react';
import { KitLayoutFields, KitOrderChoice } from './KitLayoutFields';
import { StrictNumberField, type FieldProblem } from './StrictNumberField';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { capital, padName, type PadLayout } from '../../utils/drumLayout';
import { DRUM_PADS, padList, type DrumRunRow, type PadDecision } from '../../utils/drumPads';

const actionText: Record<DrumRunRow['action'], (name: string) => string> = {
  record: () => 'empty',
  replace: (name) => `“${name}” is replaced`,
  keep: (name) => `“${name}” is kept, nothing is recorded`,
  undecided: (name) => `“${name}” is there now`,
  unseen: () => 'used by a sound that is shown elsewhere, nothing is recorded',
};
const told = ({ action, sound }: DrumRunRow) => actionText[action](sound?.name ?? '');

/** Which note is recorded for which pad of a kit. */
export function KitSettings({
  layout,
  rows,
  describeNote,
  running,
  ...props
}: {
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
  describeNote: (note: number) => string;
  running: boolean;
}) {
  const { inOrder } = layout;
  return (
    <>
      <KitOrderChoice inOrder={inOrder} disabled={running} onChange={props.onInOrder} />
      {inOrder ? (
        <>
          <div className="studio-guided-fields">
            <StrictNumberField
              label="First note"
              {...props.field('First note')}
              step={1}
              hint={describeNote}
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
          </div>
          {rows.length > 0 && (
            <ul className="studio-kit-map" aria-label="Notes and pads">
              {rows.map((row) => (
                <li key={row.padIndex} data-kit-action={row.action}>
                  <strong>{capital(padName(row))}</strong>, {describeNote(row.note)}: {told(row)}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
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
    </>
  );
}

/** Asks once what happens to the sounds that are on the pads of the run. */
export function TakenPads({
  taken,
  disabled,
  onDecide,
}: {
  taken: readonly DrumRunRow[];
  disabled: boolean;
  onDecide: (choice: PadDecision['choice']) => void;
}) {
  if (!taken.length) return null;
  const one = taken.length === 1;
  return (
    <fieldset className="studio-kit-occupied" disabled={disabled}>
      <legend>{one ? 'A pad already has a sound' : 'Some pads already have sounds'}</legend>
      <p>
        What happens to the sound{one ? '' : 's'} on {padList(taken)}?
      </p>
      {(['keep', 'replace'] as const).map((choice) => (
        <label key={choice}>
          <input
            type="radio"
            name="kit-occupied"
            // A pad that cannot be used either was not kept, so Replace is what was chosen.
            checked={taken.every(
              ({ action }) => action === choice || (choice === 'replace' && action === 'unseen'),
            )}
            onChange={() => onDecide(choice)}
          />{' '}
          {choice === 'keep'
            ? `Keep ${one ? 'it and skip its note' : 'them and skip their notes'}`
            : `Replace ${one ? 'it with the new recording' : 'them with the new recordings'}`}
        </label>
      ))}
      <p>
        Nothing is replaced before you add the recordings, and you can still change this for each of
        them. A replaced sound stays in the project without a pad.
      </p>
    </fieldset>
  );
}

/** Notes of a run that nothing was recorded for, and the buttons that play them again. */
export function LeftNotes({
  kind,
  text,
  children,
  again,
  disabled,
}: {
  kind: 'silent' | 'missing';
  text: string;
  children?: ReactNode;
  again: ReadonlyArray<{ key: string; label: string; onAgain: () => void }>;
  disabled: boolean;
}) {
  return (
    <section
      className="studio-left-notes"
      aria-label={kind === 'silent' ? 'Silent notes' : 'Unfinished notes'}
    >
      <h4>{kind === 'silent' ? 'Notes that stayed silent' : 'Finish the missing notes'}</h4>
      <p>{text}</p>
      {children}
      <div className="studio-action-row">
        {again.map(({ key, label, onAgain }) => (
          <button
            key={key}
            type="button"
            onKeyDown={ignoreHeldEnter}
            onClick={onAgain}
            disabled={disabled}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
