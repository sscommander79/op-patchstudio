import { useId, useState } from 'react';
import { useAppContext, type MultisampleFile } from '../../context/AppContext';
import {
  nearestFreeRoot,
  validateMultisampleZones,
  type RootResolution,
} from '../../utils/multisampleZones';
import { AccessibleDialog } from '../common/AccessibleDialog';

/** UI-only intent: cancel never dispatches and therefore never creates a history entry. */
export function useMultisampleRootChoice() {
  const { state, dispatch } = useAppContext();
  const heading = useId();
  const [pending, setPending] = useState<{
    index: number;
    updates: Partial<MultisampleFile>;
    files: MultisampleFile[];
  } | null>(null);
  const request = (index: number, updates: Partial<MultisampleFile>) => {
    const candidate = { ...state.multisampleFiles[index], ...updates };
    const trial = state.multisampleFiles.map((zone, i) => (i === index ? candidate : zone));
    if (
      validateMultisampleZones(trial).conflicts.some((conflict) => conflict.indices.includes(index))
    )
      setPending({ index, updates, files: state.multisampleFiles });
    else dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index, updates } });
  };
  const resolve = (resolution: RootResolution) => {
    if (!pending) return;
    if (resolution !== 'cancel' && pending.files === state.multisampleFiles)
      dispatch({
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: pending.index, updates: pending.updates, resolution },
      });
    setPending(null);
  };
  const root =
    pending?.updates.rootNote ??
    (pending ? state.multisampleFiles[pending.index]?.rootNote : 60) ??
    60;
  const nearest = pending
    ? nearestFreeRoot(
        state.multisampleFiles.filter((_, i) => i !== pending.index),
        root,
      )
    : null;
  return {
    request,
    dialog: pending && (
      <AccessibleDialog labelledBy={heading} onClose={() => resolve('cancel')}>
        <h2 id={heading}>Root note already assigned</h2>
        <p role="alert">
          This key is already assigned to another included zone (MIDI {root}). Replace the occupying
          zones, choose the nearest free key, or cancel.
        </p>
        {nearest === null && <p>No free MIDI key is available. Replace or cancel.</p>}
        {pending.files !== state.multisampleFiles && (
          <p role="alert">The zones changed. Cancel and review this assignment again.</p>
        )}
        <div className="studio-action-row">
          <button
            type="button"
            className="studio-button-secondary"
            data-initial-focus="true"
            onClick={() => resolve('cancel')}
          >
            Cancel
          </button>
          <button
            type="button"
            className="studio-button-secondary"
            disabled={nearest === null || pending.files !== state.multisampleFiles}
            onClick={() => resolve('nearest')}
          >
            Nearest free key
          </button>
          <button
            type="button"
            className="studio-button-primary"
            disabled={pending.files !== state.multisampleFiles}
            onClick={() => resolve('replace')}
          >
            Replace
          </button>
        </div>
      </AccessibleDialog>
    ),
  };
}
