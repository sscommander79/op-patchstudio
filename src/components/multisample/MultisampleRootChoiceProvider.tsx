import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  appReducer,
  useAppContext,
  type AppAction,
  type MultisampleFile,
} from '../../context/AppContext';
import {
  nearestFreeRoot,
  validateMultisampleZones,
  type RootResolution,
} from '../../utils/multisampleZones';
import { questionText } from '../../utils/removalQuestion';
import { AccessibleDialog } from '../common/AccessibleDialog';
import { MultisampleRootChoiceContext, type MultisampleLoad } from './MultisampleRootChoiceContext';

type Intent = {
  generation: number;
  target?: MultisampleFile;
  updates?: Partial<MultisampleFile>;
  load?: MultisampleLoad;
  ready: boolean;
  complete: () => void;
};
export function MultisampleRootChoiceProvider({ children }: { children: ReactNode }) {
  const { state, dispatch } = useAppContext();
  const stateRef = useRef(state);
  stateRef.current = state;
  const heading = useId();
  const [queue, setQueue] = useState<Intent[]>([]);
  const consumed = useRef(new WeakSet<Intent>());
  const finish = useCallback((intent: Intent) => {
    if (consumed.current.has(intent)) return;
    consumed.current.add(intent);
    setQueue((current) => current.filter((item) => item !== intent));
    intent.complete();
  }, []);
  const request = useCallback((index: number, updates: Partial<MultisampleFile>) => {
    const current = stateRef.current;
    const target = current.multisampleFiles[index];
    if (target)
      setQueue((queue) => [
        ...queue,
        {
          target,
          updates,
          ready: true,
          generation: current.projectGeneration ?? 0,
          complete: () => {},
        },
      ]);
  }, []);
  const requestLoad = useCallback(
    (payload: MultisampleLoad | null | Promise<MultisampleLoad | null>) =>
      new Promise<void>((complete) => {
        const intent: Intent = {
          ready: false,
          generation: stateRef.current.projectGeneration ?? 0,
          complete,
        };
        setQueue((queue) => [...queue, intent]);
        // Reserve FIFO position before decoding; attach rejection handling immediately.
        void Promise.resolve(payload).then(
          (load) => {
            if (!load) {
              finish(intent);
              return;
            }
            intent.load = load;
            intent.ready = true;
            setQueue((queue) => [...queue]);
          },
          (error) => {
            dispatch({
              type: 'SET_ERROR',
              payload: error instanceof Error ? error.message : 'Failed to load audio file',
            });
            finish(intent);
          },
        );
      }),
    [dispatch, finish],
  );
  const inspect = (intent: Intent) => {
    const current = stateRef.current;
    // Prefer the requested row object. Shared file/buffer references alone are ambiguous.
    const exact = intent.target ? current.multisampleFiles.indexOf(intent.target) : -1;
    const matches = intent.target
      ? current.multisampleFiles
          .map((zone, index) => ({ zone, index }))
          .filter(
            ({ zone }) =>
              zone.file === intent.target!.file && zone.audioBuffer === intent.target!.audioBuffer,
          )
      : [];
    const index = exact >= 0 ? exact : matches.length === 1 ? matches[0].index : -1;
    const candidate = intent.load
      ? appReducer(
          { ...current, multisampleFiles: [] },
          { type: 'LOAD_MULTISAMPLE_FILE', payload: { ...intent.load, resolution: undefined } },
        ).multisampleFiles[0]
      : index >= 0
        ? { ...current.multisampleFiles[index], ...intent.updates }
        : undefined;
    const others = current.multisampleFiles.filter((_, i) => i !== index);
    const conflict = candidate
      ? validateMultisampleZones([...others, candidate]).conflicts.find((conflict) =>
          conflict.indices.includes(others.length),
        )
      : undefined;
    return {
      current,
      index,
      candidate,
      others,
      conflict,
      occupants:
        conflict?.reason === 'duplicate-root'
          ? others.filter((_, place) => conflict.indices.includes(place))
          : [],
      capacity: Boolean(intent.load && current.multisampleFiles.length >= 24),
    };
  };
  /** What this answer does with an intent, as it was looked at. */
  const actionFor = (
    { generation: projectGeneration, load, updates }: Intent,
    { current, index, occupants }: ReturnType<typeof inspect>,
    resolution?: RootResolution,
  ): AppAction => {
    const answer = { resolution, replaces: resolution === 'replace' ? occupants : undefined };
    if (load)
      return { type: 'LOAD_MULTISAMPLE_FILE', payload: { ...load, ...answer }, projectGeneration };
    const target = current.multisampleFiles[index],
      expected = target.isLoaded ? target : undefined;
    return {
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: { index, updates: updates!, expected, ...answer },
      projectGeneration,
    };
  };
  const commit = (intent: Intent, resolution?: RootResolution) => {
    if (consumed.current.has(intent) || !intent.ready) return;
    const details = inspect(intent),
      { current, candidate, conflict, capacity } = details;
    if (resolution === 'cancel') {
      finish(intent);
      return;
    }
    if ((current.projectGeneration ?? 0) !== intent.generation || !candidate) {
      dispatch({
        type: 'SET_ERROR',
        payload: 'The assignment target changed. This file was not applied; choose it again.',
      });
      finish(intent);
      return;
    }
    if (conflict?.reason === 'invalid-root') return;
    if (conflict && !resolution) return;
    if (capacity && (resolution !== 'replace' || !conflict)) return;
    dispatch(actionFor(intent, details, resolution));
    finish(intent);
  };
  const pending = queue[0];
  const details = pending?.ready ? inspect(pending) : null;
  useEffect(() => {
    if (pending?.ready) commit(pending);
    // Revalidate when decode completes, FIFO advances, or project state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, state]);
  const value = useMemo(() => ({ request, requestLoad }), [request, requestLoad]);
  const invalid = details?.conflict?.reason === 'invalid-root';
  const count = details?.occupants.length ?? 0;
  const nearest =
    details?.candidate && !invalid && !details.capacity
      ? nearestFreeRoot(details.others, details.candidate.rootNote)
      : null;
  return (
    <MultisampleRootChoiceContext.Provider value={value}>
      {children}
      {pending && details?.candidate && (details.conflict || details.capacity) && (
        <AccessibleDialog labelledBy={heading} onClose={() => commit(pending, 'cancel')}>
          <h2 id={heading}>
            {invalid
              ? 'Invalid root note'
              : count
                ? 'Root note already assigned'
                : 'Multisample is full'}
          </h2>
          <p>{details.candidate.name}</p>
          <p role="alert">
            {invalid
              ? 'This recording has an invalid root note. Edit the root to a whole MIDI value from 0 to 127.'
              : count
                ? `This key (MIDI ${details.candidate.rootNote}) is already assigned to ${count} included recording${count === 1 ? '' : 's'}. Replace ${count} recording${count === 1 ? '' : 's'} at this note, choose the nearest free key, or cancel.`
                : 'There are 24 recordings already, and no more fit. Remove one before adding this file, or cancel.'}
          </p>
          {count > 0 && (
            <p>
              {questionText(details.current, {
                message: `Replace removes ${details.occupants.map(({ name }) => `“${name}”`).join(' and ')}.`,
                removes: actionFor(pending, details, 'replace'),
              })}
            </p>
          )}
          {details.capacity && (
            <p>There are 24 recordings already. The nearest free key cannot add another one.</p>
          )}
          <div className="studio-action-row">
            <button
              type="button"
              className="studio-button-secondary"
              data-initial-focus="true"
              onClick={() => commit(pending, 'cancel')}
            >
              Cancel
            </button>
            {invalid ? (
              <label>
                Edit the root
                <select
                  aria-label="Edit the root"
                  value=""
                  onChange={(event) => {
                    const rootNote = Number(event.target.value);
                    if (pending.load)
                      pending.load = { ...pending.load, rootNoteOverride: rootNote };
                    else pending.updates = { ...pending.updates, rootNote };
                    setQueue((queue) => [...queue]);
                  }}
                >
                  <option value="" disabled>
                    Choose a valid key
                  </option>
                  {Array.from({ length: 128 }, (_, root) => (
                    <option key={root} value={root}>
                      MIDI {root}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <button
                  type="button"
                  className="studio-button-secondary"
                  disabled={nearest === null}
                  onClick={() => commit(pending, 'nearest')}
                >
                  Nearest free key
                </button>
                <button
                  type="button"
                  className="studio-button-primary"
                  disabled={!count}
                  onClick={() => commit(pending, 'replace')}
                >
                  Replace
                </button>
              </>
            )}
          </div>
        </AccessibleDialog>
      )}
    </MultisampleRootChoiceContext.Provider>
  );
}
