import { createContext } from 'react';
import type { AppAction, MultisampleFile } from '../../context/AppContext';
export type MultisampleLoad = Extract<AppAction, { type: 'LOAD_MULTISAMPLE_FILE' }>['payload'];
export const MultisampleRootChoiceContext = createContext<{
  request: (index: number, updates: Partial<MultisampleFile>) => void;
  requestLoad: (payload: MultisampleLoad | null | Promise<MultisampleLoad | null>) => Promise<void>;
} | null>(null);
