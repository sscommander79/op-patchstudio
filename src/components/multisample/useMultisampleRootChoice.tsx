import { useContext } from 'react';
import { MultisampleRootChoiceContext } from './MultisampleRootChoiceContext';

/** The app provider owns rendering and FIFO state; callers only submit intents. */
export function useMultisampleRootChoice() {
  const context = useContext(MultisampleRootChoiceContext);
  // Isolated read-only component tests need no provider; a mutation must always have one.
  return (
    context ?? {
      request: () => {
        throw new Error('MultisampleRootChoiceProvider is required for assignments');
      },
      requestLoad: async () => {
        throw new Error('MultisampleRootChoiceProvider is required for uploads');
      },
    }
  );
}
