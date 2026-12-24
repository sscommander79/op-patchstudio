import { useId, type Ref } from 'react';

interface Props {
  inputRef: Ref<HTMLInputElement>;
  confirmed: boolean;
  /** Something was to be recorded before it was confirmed. */
  refused: boolean;
  disabled: boolean;
  onConfirm: (confirmed: boolean) => void;
}
/**
 * Asks once, for all that is still to be recorded of earlier recordings, whether the instrument is
 * back on their sound. The app cannot know: it only knows that several sounds were recorded since.
 */
export function SoundBackConfirm({ inputRef, confirmed, refused, disabled, onConfirm }: Props) {
  const reasonId = useId();
  return (
    <section className="studio-sound-back" aria-label="Sound on the instrument">
      <p id={reasonId}>
        <strong>The instrument may be on another sound now</strong>, because several sounds were
        recorded. Select the sound that you want to go on with on the instrument, then confirm it
        here.
      </p>
      <label>
        <input
          ref={inputRef}
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          aria-describedby={reasonId}
          onChange={(event) => onConfirm(event.target.checked)}
        />{' '}
        The right sound is selected on the instrument again.
      </label>
      {refused && !confirmed && (
        <p role="alert">
          Nothing was recorded, because the instrument may be on another sound. Confirm first that
          the right one is selected.
        </p>
      )}
    </section>
  );
}
