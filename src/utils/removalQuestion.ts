import { appReducer, type AppAction, type AppState } from '../context/AppContext';
import { canRetainUndoSnapshot } from './projectHistory';

/** A question, and what is done to the sounds after a yes when that takes some of them away. */
export type Question = { message: string; removes?: AppAction };

/** What is asked. It says so when the history has no room for the sounds that would go. */
export const questionText = (state: AppState, { message, removes }: Question) =>
  removes && !canRetainUndoSnapshot(state, appReducer(state, removes))
    ? `${message} This is too large for Undo, so you cannot take it back.`
    : message;
