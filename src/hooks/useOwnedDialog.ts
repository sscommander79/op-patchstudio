import { useEffect, useRef, useState, type RefObject } from 'react';

const FOCUSABLE =
  'summary, button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
interface OpenDialog {
  dialogRef: RefObject<HTMLElement | null>;
}
const dialogStack: OpenDialog[] = [];
/** Those who want to know when a dialog opened, or closed and gave the focus back. */
const watching = new Set<() => void>();
const tellWatching = () => watching.forEach((look) => look());
/** Calls it whenever a dialog has opened or closed, until what it returns is called. */
export const watchDialogs = (look: () => void) => {
  watching.add(look);
  return () => void watching.delete(look);
};
export const isDialogOpen = () => dialogStack.length > 0;

/** Whether focus may be moved to a control, which must not happen behind a dialog above it. */
export const isInTopDialog = (control: Element | null | undefined) => {
  const top = dialogStack.at(-1);
  return !top || !!top.dialogRef.current?.contains(control ?? null);
};

/** The same, and again whenever a dialog above it opens or closes. */
export function useInTopDialog(ref: RefObject<Element | null>) {
  const [inTop, setInTop] = useState(true);
  useEffect(() => {
    const look = () => setInTop(isInTopDialog(ref.current));
    look();
    return watchDialogs(look);
  }, [ref]);
  return inTop;
}

function isVisibleControl(control: HTMLElement, dialog: HTMLElement) {
  if (control.hidden || control.closest('[hidden], [aria-hidden="true"]')) return false;
  for (let node: HTMLElement | null = control; node && node !== dialog; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement && !node.open) {
      const summary = [...node.children].find((child) => child.tagName === 'SUMMARY');
      if (!summary?.contains(control)) return false;
    }
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}
function controls(dialog: HTMLElement) {
  // `:disabled` also covers a control that only its fieldset disables.
  return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (control) => !control.matches(':disabled') && isVisibleControl(control, dialog),
  );
}

/** Gives a custom modal one topmost Escape owner, a focus loop, and trigger restoration. */
export function useOwnedDialog({
  active,
  dialogRef,
  onClose,
  returnFocus,
  focusAfter,
}: {
  active: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  returnFocus?: HTMLElement | null;
  /** Set while the dialog is open, just before it closes: where the focus goes this time instead of back. */
  focusAfter?: RefObject<HTMLElement | null>;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;
  useEffect(() => {
    if (!active) return;
    const token: OpenDialog = { dialogRef },
      focused = document.activeElement instanceof HTMLElement ? document.activeElement : null,
      previous = returnRef.current ?? focused;
    const previousId = previous?.id;
    if (focusAfter) focusAfter.current = null;
    dialogStack.push(token);
    tellWatching();
    const dialog = dialogRef.current;
    queueMicrotask(() => {
      if (dialogStack.at(-1) !== token) return;
      const visible = dialog ? controls(dialog) : [];
      const initial = dialog
        ? [...dialog.querySelectorAll<HTMLElement>('[data-initial-focus="true"]')].find(
            (control) => !control.matches(':disabled') && isVisibleControl(control, dialog),
          )
        : undefined;
      const target = initial ?? visible[0] ?? dialog;
      target?.focus();
    });
    const key = (event: KeyboardEvent) => {
      if (dialogStack.at(-1) !== token || !dialogRef.current) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = controls(dialogRef.current);
      if (!items.length) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }
      const first = items[0],
        last = items[items.length - 1],
        current = document.activeElement;
      // Focus may also rest on text between the controls, so the ends are found by position.
      const none = (side: number) =>
        !items.some((item) => current!.compareDocumentPosition(item) & side);
      if (!dialogRef.current.contains(current)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && none(Node.DOCUMENT_POSITION_PRECEDING)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && none(Node.DOCUMENT_POSITION_FOLLOWING)) {
        event.preventDefault();
        first.focus();
      } else {
        // Safari may leave out buttons, and then the last control that it goes to can be any of them.
        const end = event.shiftKey ? last : first;
        setTimeout(() => {
          if (dialogStack.at(-1) === token && !dialogRef.current?.contains(document.activeElement))
            end.focus();
        });
      }
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      const index = dialogStack.lastIndexOf(token),
        wasTop = index === dialogStack.length - 1,
        after = focusAfter?.current;
      if (index >= 0) dialogStack.splice(index, 1);
      queueMicrotask(() => {
        if (wasTop) {
          // A dialog that is still open keeps the focus: where it was, or at its beginning.
          const below = dialogStack.at(-1)?.dialogRef.current,
            same = previousId ? document.getElementById(previousId) : null;
          const target =
            [after, previous, same, focused].find(
              (control) =>
                control?.isConnected &&
                isInTopDialog(control) &&
                !control.matches(':disabled') &&
                isVisibleControl(control, below ?? document.body),
            ) ??
            (below && (controls(below)[0] ?? below));
          target?.focus();
        }
        tellWatching();
      });
    };
  }, [active, dialogRef, focusAfter]);
}
