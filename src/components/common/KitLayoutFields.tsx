import { useId } from 'react';
import {
  capital,
  DRUM_LAYOUT,
  namedPad,
  padNote,
  padNoteField,
  type PadLayout,
} from '../../utils/drumLayout';
import type { DrumRunRow } from '../../utils/drumPads';
import { StrictNumberField, type FieldProblem } from './StrictNumberField';

/** Whether each pad gets the note of its sound, or the notes go to the pads in turn. */
export function KitOrderChoice({
  inOrder,
  disabled,
  onChange,
}: {
  inOrder: boolean;
  disabled: boolean;
  onChange: (inOrder: boolean) => void;
}) {
  return (
    <fieldset className="studio-kit-order" disabled={disabled}>
      <legend>Where should each sound go?</legend>
      {[true, false].map((choice) => (
        <label key={String(choice)}>
          <input
            type="radio"
            name="kit-order"
            checked={inOrder === choice}
            onChange={() => onChange(choice)}
          />{' '}
          <span>
            {choice
              ? 'In order: the first note goes to the first pad, the next note to the next pad'
              : 'Match the OP-XY layout: each pad gets the note of its own sound'}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** All pads of the OP-XY with the note of each, which can be changed, or the pad left out. */
export function KitLayoutFields({
  layout,
  rows,
  soundOn,
  noteName,
  actionText,
  field,
  disabled,
  onNote,
  onLeaveOut,
  onStandardNotes,
}: {
  layout: PadLayout;
  /** The pads that are not left out. */
  rows: readonly DrumRunRow[];
  /** The name of the sound that is on a pad now. */
  soundOn: (padIndex: number) => string | undefined;
  noteName?: (note: number) => string;
  actionText: (row: DrumRunRow) => string;
  field: (label: string) => FieldProblem;
  disabled: boolean;
  onNote: (padIndex: number, note: number) => void;
  onLeaveOut: (padIndex: number, out: boolean) => void;
  onStandardNotes: () => void;
}) {
  const id = useId(),
    changed = Object.keys(layout.notes).length;
  return (
    <>
      <p>
        Your instrument plays the note that has the sound of the pad in most drum kits (General
        MIDI). If your kit has it on another note, change the number. Clear the box of a pad to
        leave it out.
      </p>
      <p>
        Most kits have only some of these sounds, so silent notes are normal. They are listed after
        the recording.
      </p>
      <div className="studio-action-row">
        <button
          type="button"
          onClick={onStandardNotes}
          disabled={disabled}
          aria-describedby={`${id}changed`}
        >
          Put the standard notes back
        </button>
        <span id={`${id}changed`}>
          {changed
            ? `${changed} ${changed === 1 ? 'note is' : 'notes are'} changed`
            : 'No note is changed'}
        </span>
      </div>
      <ul className="studio-kit-map studio-kit-layout" aria-label="Notes and pads">
        {DRUM_LAYOUT.map(({ name, note: standard }, padIndex) => {
          const row = rows.find((other) => other.padIndex === padIndex),
            note = padNote(layout, padIndex),
            label = padNoteField(padIndex),
            { problem, ...rest } = field(label),
            sound = soundOn(padIndex),
            hint = (typed: number) =>
              [noteName?.(typed), typed !== standard && `standard ${standard}`]
                .filter(Boolean)
                .join(', ');
          return (
            <li key={name} data-kit-action={row?.action ?? 'out'}>
              <div>
                <label>
                  <input
                    type="checkbox"
                    aria-label={`Record ${namedPad(padIndex)}`}
                    aria-describedby={`${id}${padIndex}`}
                    checked={!!row}
                    disabled={disabled}
                    onChange={(event) => onLeaveOut(padIndex, !event.target.checked)}
                  />
                  <strong>{capital(namedPad(padIndex))}</strong>
                </label>
                <span id={`${id}${padIndex}`}>
                  {row ? actionText(row) : `left out${sound ? `, “${sound}” stays` : ''}`}
                </span>
              </div>
              <StrictNumberField
                label={label}
                shownLabel="Note"
                {...rest}
                problem={problem ?? (row?.shared ? 'Another pad has this note too.' : undefined)}
                hint={hint}
                value={note}
                min={0}
                max={127}
                step={1}
                disabled={disabled || !row}
                set={(next) => onNote(padIndex, next)}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}
