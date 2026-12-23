import { useId, useLayoutEffect, useRef } from 'react';

/**
 * The one question asked before a change that Undo cannot keep. The matching check is
 * `canRetainUndoSnapshot`; nothing may be applied before `onConfirm`.
 */
export function UndoLossWarning({
  backLabel,
  onConfirm,
  onBack,
}: {
  backLabel: string;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const warning = useId();
  const confirm = useRef<HTMLButtonElement>(null);
  // Before paint, so focus never rests on a button this question has just disabled.
  useLayoutEffect(() => confirm.current?.focus(), []);
  return (
    <div role="alert">
      <p id={warning}>
        This change is too large to keep in Undo. Applying it clears all Undo history for this
        session.
      </p>
      <div className="studio-utility-actions">
        <button
          ref={confirm}
          type="button"
          className="studio-button-primary"
          data-initial-focus="true"
          aria-describedby={warning}
          onClick={onConfirm}
        >
          Apply without Undo
        </button>
        <button type="button" className="studio-button-secondary" onClick={onBack}>
          {backLabel}
        </button>
      </div>
    </div>
  );
}
