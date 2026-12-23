import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useAppContext } from '../../context/AppContext';
import {
  describeFeedback,
  emptyQueue,
  quotedTarget,
  reportLabel,
  transition,
  type ActiveAttempt,
  type Identity,
  type QueueEvent,
  type QueueState,
  type Result,
  type Target,
} from './exportQueue';

/** One queue card exists at a time; a newer one replaces it. */
const CARD_ID = 'library-download-queue';
const CANCELED = 'Export canceled. No ZIP was downloaded.';

/** What an export function may do while it runs. Late calls change nothing. */
export interface ExportRun {
  target: Target;
  signal: AbortSignal;
  /** Throws once this attempt is canceled or no longer owns the page. */
  check(): void;
  progress(text: string): void;
  /** Replaces the identity taken from the list with the one actually read. */
  resolve(target: Target): void;
  warn(warnings: string[]): void;
}

export type PerformExport = (run: ExportRun) => Promise<{ status: string; line: string }>;

interface Options {
  /** The listed presets, to tell same-named ones apart. */
  known: readonly Identity[];
  perform: PerformExport;
  /** Runs before the screen changes, so focus can be moved off a control about to go. */
  beforeChange: (previous: QueueState, next: QueueState) => void;
}

export function useExportQueue(options: Options) {
  const { dispatch } = useAppContext();
  const [snapshot, setSnapshot] = useState(emptyQueue);
  const current = useRef(emptyQueue);
  const latest = useRef(options);
  latest.current = options;
  const card = useRef('');

  // State, not a memo: its identity bounds the leave cleanup, so it must never be rebuilt.
  // `dispatch` is the reducer's, and stable.
  const [queue] = useState(() => {
    const identities = (state: QueueState) => [
      ...latest.current.known,
      ...[state.active, ...state.waiting].flatMap((attempt) =>
        attempt?.target.kind === 'preset' ? [attempt.target.preset] : [],
      ),
    ];
    const quoted = (target: Target) => quotedTarget(target, identities(current.current));
    const label = (target: Target) => reportLabel(target, identities(current.current));
    const feedback = (state: QueueState) => describeFeedback(state, quoted, label);

    /** The pinned card is the visible copy of the page's one announced message. */
    const showCard = (state: QueueState) => {
      const view = feedback(state);
      const key = view ? `${state.feedback!.sequence} ${view.message}` : '';
      if (key === card.current) return;
      if (card.current) dispatch({ type: 'REMOVE_NOTIFICATION', payload: CARD_ID });
      card.current = key;
      if (view)
        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: { id: CARD_ID, type: 'info', ...view, pinned: true, silent: true },
        });
    };

    const send = (event: QueueEvent) => {
      const previous = current.current;
      const next = transition(previous, event);
      if (next === previous) return;
      latest.current.beforeChange(previous, next);
      current.current = next;
      setSnapshot(next);
      showCard(next);
      if (next.active && next.active.id !== previous.active?.id) void start(next.active);
    };

    const start = async (attempt: ActiveAttempt) => {
      const { id, controller } = attempt;
      const { signal } = controller;
      let target = attempt.target;
      const settle = (result: Result) => send({ type: 'settle', attempt: id, result });
      try {
        const { status, line } = await latest.current.perform({
          target,
          signal,
          check: () => {
            if (signal.aborted || current.current.active?.id !== id)
              throw new DOMException('Export canceled', 'AbortError');
          },
          progress: (progress) => send({ type: 'progress', attempt: id, progress }),
          resolve: (resolved) => {
            target = resolved;
            send({ type: 'resolve', attempt: id, target });
          },
          // Painted before the heavy work that follows.
          warn: (warnings) => flushSync(() => send({ type: 'warn', attempt: id, warnings })),
        });
        settle({ outcome: 'done', status, line });
      } catch (error) {
        const heading = label(target);
        if (signal.aborted) {
          settle({ outcome: 'canceled', status: CANCELED, line: `${heading}: ${CANCELED}` });
          return;
        }
        const name = target.kind === 'preset' ? target.preset.name : heading;
        const message =
          error instanceof Error
            ? error.message
            : target.kind === 'preset'
              ? 'Export failed'
              : 'Batch export failed';
        // Some messages already start with the preset's name; do not say it twice.
        const detail = message.startsWith(`${name}: `) ? message.slice(name.length + 2) : message;
        settle({ outcome: 'failed', error: `${heading}: ${detail}` });
      }
    };

    return {
      quoted,
      label,
      identities,
      feedback,
      request: (target: Target) => send({ type: 'request', target }),
      cancel: (attempt: number) => {
        const { active } = current.current;
        send({ type: 'cancel', attempt });
        if (active?.id === attempt) active.controller.abort();
      },
      remove: (presetIds: string[]) => send({ type: 'gone', presetIds }),
      present: (presetIds: string[]) => send({ type: 'present', presetIds }),
      /** Drops everything and names what will now not be downloaded. */
      leave: () => {
        const state = current.current;
        const dropped = [
          ...(state.active && !state.active.cancelling ? [state.active] : []),
          ...state.waiting,
        ].map((attempt) => quoted(attempt.target));
        send({ type: 'leave' });
        state.active?.controller.abort();
        if (dropped.length)
          dispatch({
            type: 'ADD_NOTIFICATION',
            payload: {
              id: `library-leave-${Date.now()}`,
              type: 'info',
              title: 'Download canceled',
              message: `Leaving the library canceled ${dropped.join(', ')}. Nothing was downloaded.`,
            },
          });
      },
    };
  });

  useEffect(() => queue.leave, [queue]);

  return { ...queue, snapshot };
}
