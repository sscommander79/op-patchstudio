import { useId, useLayoutEffect, useRef, useState } from 'react';
import { isInTopDialog } from '../../hooks/useOwnedDialog';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';

/**
 * The one question asked before a change that Undo cannot keep. The project holds the change
 * itself (see `undoQuestions`); `onConfirm` only says yes to it.
 *
 * What opened the question must never answer it. Focus therefore goes to the warning, and
 * applying takes two different controls: a double-click can at most tick the box.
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
  const id = useId();
  const whole = useRef<HTMLDivElement>(null);
  const warning = useRef<HTMLParagraphElement>(null);
  const [agreed, setAgreed] = useState(false);
  // Before paint, so focus never rests on a button this question has just disabled.
  useLayoutEffect(() => {
    if (isInTopDialog(warning.current)) warning.current?.focus({ preventScroll: true });
    // Focus alone would show the warning but leave the answers below the edge of a small screen.
    whole.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <div ref={whole} role="alert" onKeyDown={ignoreHeldEnter}>
      <p id={id} ref={warning} tabIndex={-1} data-initial-focus="true">
        This change is too large to keep in Undo. Applying it clears all Undo history for this
        session.
      </p>
      <label className="studio-check-row">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
        />{' '}
        Clear Undo history for this session
      </label>
      <div className="studio-utility-actions">
        <button
          type="button"
          className="studio-button-primary"
          aria-describedby={id}
          disabled={!agreed}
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
