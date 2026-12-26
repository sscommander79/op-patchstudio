import { useEffect, useRef } from 'react';
import { useAppContext } from '../context/AppContext';
import { windowClosedNotice } from '../utils/windowClosedNotice';

/**
 * The project that a window or a question was opened in, until it closes. What is chosen there is sent
 * with it, so that no other project takes it. Another project closes it, with a notice.
 */
export function useOpenedProject(isOpen: boolean, onClose: () => void) {
  const { state, dispatch } = useAppContext();
  const { projectGeneration = 0, notifications } = state;
  const opened = useRef<number | null>(null);
  if (!isOpen) opened.current = null;
  else opened.current ??= projectGeneration;
  const project = opened.current ?? projectGeneration;
  const close = useRef(onClose);
  close.current = onClose;
  const replaced = project !== projectGeneration,
    // By a yes that came after the project.
    isTold =
      replaced && notifications.some(({ id }) => id === windowClosedNotice(projectGeneration).id);
  useEffect(() => {
    if (!replaced) return;
    close.current();
    if (!isTold)
      dispatch({ type: 'ADD_NOTIFICATION', payload: windowClosedNotice(projectGeneration) });
  }, [replaced, isTold, projectGeneration, dispatch]);
  return project;
}
