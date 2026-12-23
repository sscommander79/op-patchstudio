import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';

/** The second press of a double-click or double-tap comes sooner than this. */
const FRESH_PRESS_MS = 500;
/** The clock that `event.timeStamp` is read from. */
const eventTime = () => new Event('time').timeStamp;

/**
 * The one question asked before a change that Undo cannot keep. The project holds the change
 * itself (see `undoQuestions`); `onConfirm` only says yes to it.
 *
 * What opened the question must never answer it. Focus therefore goes to the warning and not to
 * a button, a held Enter does not count, and a press counts only if it began a moment after the
 * question appeared and is not the tail of a double-click.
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
  const shownAt = useRef(Infinity);
  const [ready, setReady] = useState(false);
  // Before paint, so focus never rests on a button this question has just disabled.
  useLayoutEffect(() => {
    shownAt.current = eventTime();
    warning.current?.focus({ preventScroll: true });
    // Focus alone would show the warning but leave the answers below the edge of a small screen.
    whole.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), FRESH_PRESS_MS);
    return () => window.clearTimeout(timer);
  }, []);
  /** Whether the current run of clicks began on the confirm button itself. */
  const ownClicks = useRef(false);
  return (
    <div ref={whole} role="alert" onKeyDown={ignoreHeldEnter}>
      <p id={id} ref={warning} tabIndex={-1} data-initial-focus="true">
        This change is too large to keep in Undo. Applying it clears all Undo history for this
        session.
      </p>
      <div className="studio-utility-actions">
        <button
          type="button"
          className="studio-button-primary"
          aria-describedby={id}
          // Not `disabled`: Tab must reach it from the first moment.
          aria-disabled={!ready || undefined}
          style={ready ? undefined : { opacity: 0.5, cursor: 'default' }}
          onClick={(event) => {
            // 0 is a key or a screen reader, 1 a first click; more continues an earlier one.
            if (event.detail <= 1) ownClicks.current = true;
            if (!ready || event.timeStamp - shownAt.current < FRESH_PRESS_MS) return;
            if (ownClicks.current) onConfirm();
          }}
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
