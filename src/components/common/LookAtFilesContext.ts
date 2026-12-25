import { createContext } from 'react';

/** Whether files for a kit are always shown before they are added, and how to change that. */
export const LookAtFilesContext = createContext<[boolean, (look: boolean) => void]>([
  false,
  () => {},
]);
