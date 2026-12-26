import { useEffect, useRef } from 'react';
import { isDialogOpen } from './useOwnedDialog';

/** Gives the heading of a page the focus when the page comes, unless a dialog has it. */
export function useHeadingOnArrival() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!isDialogOpen()) heading.current?.focus();
  }, []);
  return heading;
}
