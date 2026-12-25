import { useCallback, useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useProjectHistory } from '../context/AppContext';

export function useProjectEditGesture(token: string) {
  const { beginEdit, endEdit, cancelEdit } = useProjectHistory();
  const activeRef = useRef(false);
  // Set while a pointer holds the control. Takes the listeners away again.
  const letGoRef = useRef<(() => void) | null>(null);
  const endWaitsRef = useRef(false);

  const begin = useCallback(() => {
    // A field that is still typed in stores its number when it is left. That comes before this step.
    const field = document.activeElement;
    if (field instanceof HTMLInputElement && field.type === 'number') field.blur();
    activeRef.current = true;
    beginEdit(token);
  }, [beginEdit, token]);

  const end = useCallback(
    (cause?: object) => {
      if (!activeRef.current) return;
      // A window that opens takes the focus, but a held control goes on moving.
      if (letGoRef.current && cause && 'type' in cause && cause.type === 'blur') {
        endWaitsRef.current = true;
        return;
      }
      letGoRef.current?.();
      activeRef.current = false;
      endEdit(token);
    },
    [endEdit, token],
  );

  const cancel = useCallback(() => {
    letGoRef.current?.();
    if (!activeRef.current) return;
    activeRef.current = false;
    cancelEdit(token);
  }, [cancelEdit, token]);

  useEffect(() => cancel, [cancel]);

  const beginForPointer = useCallback(() => {
    letGoRef.current?.();
    const letGo = () => {
      window.removeEventListener('pointerup', letGo, true);
      window.removeEventListener('pointercancel', taken, true);
      letGoRef.current = null;
    };
    const taken = () => {
      letGo();
      if (endWaitsRef.current) end();
    };
    window.addEventListener('pointerup', letGo, true);
    window.addEventListener('pointercancel', taken, true);
    letGoRef.current = letGo;
    endWaitsRef.current = false;
    begin();
  }, [begin, end]);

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
    begin,
    end,
    cancel,
    sliderProps: {
      onPointerDownCapture: beginForPointer,
      onKeyDownCapture: beginForSliderKey,
    },
  };
}
