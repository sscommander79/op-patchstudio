import { useCallback, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useProjectHistory } from '../context/AppContext';

/** The pointer that pressed the control, from then until its step has ended. */
interface Held {
  pointerId: number;
  control: Element;
  /** It was let go or taken away, so another pointer can press the control now. */
  leaving: boolean;
  forget: () => void;
}

/** What can end the holding of a control, wherever it happens. */
const LET_GO = ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'blur'];

/** Makes one step of Undo out of everything that a control changes while it is held. */
export function useProjectEditGesture(token: string) {
  const { beginEdit, endEdit } = useProjectHistory();
  const activeRef = useRef(false);
  const heldRef = useRef<Held | null>(null);

  const finish = useCallback(() => {
    heldRef.current?.forget();
    heldRef.current = null;
    if (!activeRef.current) return;
    activeRef.current = false;
    endEdit(token);
  }, [endEdit, token]);

  // The control went away, alone or with everything here. What it changed stays, as a step.
  useLayoutEffect(() => finish, [finish]);
  useLayoutEffect(() => {
    if (heldRef.current && !heldRef.current.control.isConnected) finish();
  });

  const begin = useCallback(() => {
    // A field that is still typed in stores its number when it is left. That comes before this step.
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && field.type === 'number') field.blur();
    activeRef.current = true;
    beginEdit(token);
  }, [beginEdit, token]);

  /**
   * For a key that goes up and for the focus. While a pointer holds the control only that pointer
   * ends the step: a window that opens takes the focus, but the control goes on moving.
   */
  const end = useCallback(() => {
    if (!heldRef.current) finish();
  }, [finish]);

  const beginForPointer = useCallback(
    ({ pointerId, pointerType, target }: ReactPointerEvent<HTMLElement>) => {
      const before = heldRef.current;
      if (before && before.pointerId !== pointerId && !before.leaving) return;
      finish();
      let last: number | undefined;
      const hear = (event: Event) => {
        if (event.type === 'blur') {
          // Of the window itself. A control that loses the focus is still held.
          if (!(event.target instanceof Node)) leave();
        } else if ('touches' in event) {
          if (held.leaving && !(event as TouchEvent).touches.length) leave();
        } else if ((event as PointerEvent).pointerId === pointerId) {
          held.leaving = true;
          // The browser scrolls with this finger, and a slider goes on following it until it is lifted.
          if (event.type === 'pointerup' || pointerType !== 'touch') leave();
        }
      };
      const held: Held = {
        pointerId,
        control: target as Element,
        leaving: false,
        forget: () => {
          LET_GO.forEach((type) => window.removeEventListener(type, hear, true));
          window.clearTimeout(last);
        },
      };
      // The control hears of the same movement after this, and can change once more.
      const leave = () => {
        held.leaving = true;
        window.clearTimeout(last);
        last = window.setTimeout(finish);
      };
      LET_GO.forEach((type) => window.addEventListener(type, hear, true));
      heldRef.current = held;
      begin();
    },
    [begin, finish],
  );

  const beginForSliderKey = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowUp'
      )
        begin();
    },
    [begin],
  );

  return {
    end,
    sliderProps: {
      onPointerDownCapture: beginForPointer,
      onKeyDownCapture: beginForSliderKey,
    },
  };
}
