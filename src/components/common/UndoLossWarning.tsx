import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';

/** The second press of a double-click or double-tap comes sooner than this. */
const FRESH_PRESS_MS = 500;
/** The clock that `event.timeStamp` is read from. */
const eventTime = () => new Event('time').timeStamp;
/** The latest press anywhere: a pointer, Space or Enter. */
interface Press {
  byKey: boolean;
  /** It began on the confirm button while that accepted presses. */
  good: boolean;
  releasedAt?: number;
}

/**
 * The one question asked before a change that Undo cannot keep. The project holds the change
 * itself (see `undoQuestions`); `onConfirm` only says yes to it.
 *
 * What opened the question must never answer it. Focus therefore goes to the warning and not to
 * a button, a held Enter does not count, and a press counts only if it began, and not just ended,
 * a moment after the question appeared and is not the tail of a double-click.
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
  const confirm = useRef<HTMLButtonElement>(null);
  const acceptsFrom = useRef(Infinity);
  const [ready, setReady] = useState(false);
  // Before paint, so focus never rests on a button this question has just disabled.
  useLayoutEffect(() => {
    warning.current?.focus({ preventScroll: true });
    // Focus alone would show the warning but leave the answers below the edge of a small screen.
    whole.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      acceptsFrom.current = eventTime();
      setReady(true);
    }, FRESH_PRESS_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const press = useRef<Press | null>(null);
  // A click only tells when a press ended. Listening everywhere shows where and when it began.
  useLayoutEffect(() => {
    const onButton = ({ target }: Event) => Boolean(confirm.current?.contains(target as Node));
    const begin = (event: Event, byKey: boolean) => {
      const good = onButton(event) && event.timeStamp >= acceptsFrom.current;
      press.current = { byKey, good };
    };
    const end = (event: Event, byKey: boolean) => {
      if (press.current && press.current.byKey !== byKey) return;
      // Released elsewhere, it causes no click here. Without a known beginning it is not good.
      const good = press.current?.good ?? false;
      press.current = onButton(event) ? { byKey, good, releasedAt: event.timeStamp } : null;
    };
    const down = (event: PointerEvent) => !event.button && begin(event, false);
    const up = (event: PointerEvent) => !event.button && end(event, false);
    const cancelled = () => {
      if (!press.current?.byKey) press.current = null;
    };
    const keyDown = (event: KeyboardEvent) => {
      if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) begin(event, true);
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') end(event, true);
      // Enter clicks when it goes down, so nothing follows any more.
      else if (event.key === 'Enter' && press.current?.byKey) press.current = null;
    };
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    document.addEventListener('pointerdown', down, options);
    document.addEventListener('pointerup', up, options);
    document.addEventListener('pointercancel', cancelled, options);
    document.addEventListener('keydown', keyDown, options);
    document.addEventListener('keyup', keyUp, options);
    return () => listening.abort();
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
          ref={confirm}
          type="button"
          className="studio-button-primary"
          aria-describedby={id}
          // Not `disabled`: Tab must reach it from the first moment.
          aria-disabled={!ready || undefined}
          style={ready ? undefined : { opacity: 0.5, cursor: 'default' }}
          onClick={(event) => {
            // 0 is a key or a screen reader, 1 a first click; more continues an earlier one.
            if (event.detail <= 1) ownClicks.current = true;
            const made = press.current;
            press.current = null;
            // A finger that slid off leaves a press without a click; it is soon forgotten. A click
            // without any press comes from a screen reader or voice control.
            const isRecent =
              made && event.timeStamp - (made.releasedAt ?? event.timeStamp) <= FRESH_PRESS_MS;
            const counts = isRecent ? made.good : event.timeStamp >= acceptsFrom.current;
            if (counts && ownClicks.current) onConfirm();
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
