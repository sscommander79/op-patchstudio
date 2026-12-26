import { useCallback, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useProjectHistory } from '../context/AppContext';

/** The pointer that pressed the control, from then until its step has ended. */
interface Held {
  pointerId: number;
  control: Element;
  /** The finger of this pointer, which goes on after the browser took the pointer away. */
  finger?: number;
  /** The browser took the pointer of a finger, which still holds the control until it is lifted. */
  waitsForFinger: boolean;
  /** It was let go, so another pointer can press the control now. */
  leaving: boolean;
  forget: () => void;
}

/** What tells of the holding of a control, wherever it happens. */
const HEARD = ['pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel', 'blur'];
/** The keys that move a slider. */
const MOVING = /^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/;

/** Makes one step of Undo out of everything that a control changes while it is held. */
export function useProjectEditGesture(token: string) {
  const { beginEdit, endEdit } = useProjectHistory();
  const activeRef = useRef(false);
  const heldRef = useRef<Held | null>(null);
  /** The last key that went down, which is the one that still moves the slider. */
  const keyRef = useRef('');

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
   * A Mac does not tell that a key went up while Command is held, so Command ends the step as well.
   */
  const end = useCallback(
    (event?: object) => {
      const { type, key } = (event ?? {}) as Partial<KeyboardEvent>;
      if (type === 'keyup' && key !== keyRef.current && key !== 'Meta') return;
      if (!heldRef.current) finish();
    },
    [finish],
  );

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
        } else if ('changedTouches' in event) {
          const changed = [...(event as TouchEvent).changedTouches];
          if (event.type === 'touchstart')
            held.finger ??= changed.find(({ target }) => target === held.control)?.identifier;
          else if (
            held.waitsForFinger &&
            changed.some(({ identifier }) => identifier === (held.finger ?? identifier))
          )
            leave();
        } else if ((event as PointerEvent).pointerId === pointerId) {
          // The browser scrolls with this finger, and a slider goes on following it until it is lifted.
          if (event.type === 'pointerup' || pointerType !== 'touch') leave();
          else held.waitsForFinger = true;
        }
      };
      const held: Held = {
        pointerId,
        control: target as Element,
        waitsForFinger: false,
        leaving: false,
        forget: () => {
          HEARD.forEach((type) => window.removeEventListener(type, hear, true));
          window.clearTimeout(last);
        },
      };
      // The control hears of the same movement after this, and can change once more.
      const leave = () => {
        held.leaving = true;
        window.clearTimeout(last);
        last = window.setTimeout(finish);
      };
      HEARD.forEach((type) => window.addEventListener(type, hear, true));
      heldRef.current = held;
      begin();
    },
    [begin, finish],
  );

  const beginForSliderKey = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (!MOVING.test(event.key)) return;
      // The pointer was let go just now, and what it did is a step of its own.
      if (heldRef.current?.leaving) finish();
      keyRef.current = event.key;
      begin();
    },
    [begin, finish],
  );

  return {
    end,
    sliderProps: {
      onPointerDownCapture: beginForPointer,
      onKeyDownCapture: beginForSliderKey,
    },
  };
}
