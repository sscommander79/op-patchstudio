import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useAppContext } from '../../context/AppContext';
import {
  describeFeedback,
  emptyQueue,
  isFact,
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

/** One queue card exists at a time. Each has its own id, so a press cannot reach the next. */
const CARD_ID = 'library-download-queue';
const CANCELED = 'Export canceled. No ZIP was downloaded.';
/** How long a message about something that already happened stays up. */
const FACT_MS = 5000;
/** How long after letting go a click may still come. A touch that scrolls or is held gives none. */
const CLICK_MS = 300;

let notices = 0;
/** Unique even for notifications made within one clock tick. */
export const noticeId = () => `library-${Date.now().toString(36)}-${++notices}`;

/**
 * Holds changes to the screen back while a button is being pressed. An export that ends moves the
 * list below it, and a press that ends on another element than it began on is no click. What is not
 * held back is painted with `flushSync`: left to React, it could still come under a new press.
 */
function pressGuard() {
  let press: 'none' | 'held' | 'released' = 'none';
  let timer: number | undefined;
  const waiting = new Set<() => void>();
  const release = () => {
    window.clearTimeout(timer);
    press = 'none';
    const changes = [...waiting];
    waiting.clear();
    changes.forEach((change) => change());
  };
  const end = () => flushSync(release);
  return {
    /** At once, or when the present press is over. The same change waits only once. */
    whenFree: (change: () => void) => {
      if (press === 'none') change();
      else waiting.add(change);
    },
    watch: () => {
      const heard = new AbortController();
      const on = (type: keyof WindowEventMap, listener: (event: Event) => void, capture = true) =>
        window.addEventListener(type, listener, { capture, signal: heard.signal });
      on('pointerdown', (event) => {
        const { button, target } = event as PointerEvent;
        // Not the list of a select, which may open without ever telling that it was let go.
        const control = target instanceof Element && target.closest('button, a, label, input');
        if (button || !control) return;
        window.clearTimeout(timer);
        press = 'held';
      });
      on('pointerup', () => {
        if (press !== 'held') return;
        press = 'released';
        timer = window.setTimeout(end, CLICK_MS);
      });
      // After the page has dealt with it. The page itself clicks a link to download a file, which
      // does not end a press that is still held.
      on('click', () => press === 'released' && end(), false);
      on('pointercancel', end);
      on('contextmenu', end);
      on('blur', (event) => !(event.target instanceof Element) && end());
      on('pagehide', end);
      return () => {
        heard.abort();
        release();
      };
    },
  };
}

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

/** Resolves to what happened, naming the export. */
export type PerformExport = (run: ExportRun) => Promise<string>;

interface Options {
  /** The listed presets, to tell same-named ones apart. */
  known: readonly Identity[];
  perform: PerformExport;
  /** Runs before the screen changes, so focus can be moved off a control about to go. */
  beforeChange: (previous: QueueState, next: QueueState) => void;
}

export function useExportQueue(options: Options) {
  const { state: app, dispatch } = useAppContext();
  const [snapshot, setSnapshot] = useState(emptyQueue);
  const current = useRef(emptyQueue);
  const latest = useRef(options);
  latest.current = options;
  /** What the last card said, and under which id it was added. */
  const card = useRef({ key: '', id: '' });
  /** The message whose card the user closed: it does not come back. */
  const dismissed = useRef<number | undefined>(undefined);
  /** The card as last added, until the queue removes or replaces it. */
  const added = useRef<{ payload: object; sequence: number; seen: boolean } | null>(null);

  // State, not a memo: its identity bounds the leave cleanup, so it must never be rebuilt.
  // `dispatch` is the reducer's, and stable.
  const [queue] = useState(() => {
    const guard = pressGuard();
    // Every preset met since the reports were last cleared, under each name it had. Names are told
    // apart against these, so a detail stays when the other preset is deleted or renamed.
    const met = new Map<string, Identity>();
    const identities = (state: QueueState) => {
      for (const preset of [
        ...latest.current.known,
        ...[state.active, ...state.waiting].flatMap((attempt) =>
          attempt?.target.kind === 'preset' ? [attempt.target.preset] : [],
        ),
      ])
        met.set(`${preset.id} ${preset.name}`, preset);
      return [...met.values()];
    };
    const quoted = (target: Target) => quotedTarget(target, identities(current.current));
    const label = (target: Target) => reportLabel(target, identities(current.current));
    const feedback = (state: QueueState) => {
      const listed = identities(state);
      return describeFeedback(
        state,
        (target) => quotedTarget(target, listed),
        (target) => reportLabel(target, listed),
      );
    };

    /** The pinned card is the visible copy of the page's one announced message. */
    const showCard = (state: QueueState) => {
      const view = feedback(state);
      const key = view ? `${state.feedback!.sequence} ${view.message}` : '';
      if (key === card.current.key) return;
      if (card.current.id) dispatch({ type: 'REMOVE_NOTIFICATION', payload: card.current.id });
      card.current = { key, id: '' };
      added.current = null;
      if (!view || state.feedback!.sequence === dismissed.current) return;
      card.current.id = `${CARD_ID}-${++notices}`;
      const payload = {
        id: card.current.id,
        type: 'info' as const,
        ...view,
        pinned: true,
        silent: true,
      };
      added.current = { payload, sequence: state.feedback!.sequence, seen: false };
      dispatch({ type: 'ADD_NOTIFICATION', payload });
    };

    const show = () => {
      setSnapshot(current.current);
      showCard(current.current);
    };

    const send = (event: QueueEvent) => {
      const previous = current.current;
      // A request on an idle page clears the reports, and with them the need to remember.
      if (event.type === 'request' && !previous.active) met.clear();
      // Before the change, which may be what removes a twin.
      identities(previous);
      const next = transition(previous, event);
      if (next === previous) return;
      latest.current.beforeChange(previous, next);
      current.current = next;
      guard.whenFree(show);
      if (next.active && next.active.id !== previous.active?.id) void start(next.active);
    };

    const present = (presets: readonly Identity[]) =>
      send({
        type: 'present',
        presets: presets.map(({ id, name, type, createdAt }) => ({ id, name, type, createdAt })),
      });

    /** For what an export does by itself, at any moment and so also just before a press. */
    const sendNow = (event: QueueEvent) => flushSync(() => send(event));

    const start = async (attempt: ActiveAttempt) => {
      const { id, controller } = attempt;
      const { signal } = controller;
      let target = attempt.target;
      const settle = (result: Result) => sendNow({ type: 'settle', attempt: id, result });
      try {
        const line = await latest.current.perform({
          target,
          signal,
          check: () => {
            if (signal.aborted || current.current.active?.id !== id)
              throw new DOMException('Export canceled', 'AbortError');
          },
          progress: (progress) => sendNow({ type: 'progress', attempt: id, progress }),
          resolve: (resolved) => {
            target = resolved;
            sendNow({ type: 'resolve', attempt: id, target });
          },
          // Painted before the heavy work that follows.
          warn: (warnings) => sendNow({ type: 'warn', attempt: id, warnings }),
        });
        settle({ outcome: 'done', line });
      } catch (error) {
        const heading = label(target);
        if (signal.aborted) {
          settle({ outcome: 'canceled', line: `${heading}: ${CANCELED}` });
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
      ...guard,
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
      present,
      renamed: ({ id, name, type, createdAt }: Identity) =>
        send({ type: 'renamed', preset: { id, name, type, createdAt } }),
      expire: (sequence: number) => sendNow({ type: 'expire', sequence }),
      /** Rewords the card when the listed presets change how a name must be told apart. */
      reword: () => showCard(current.current),
      /** A card that was up and went without the queue removing it was closed by the user. */
      noticesShown: (notifications: readonly object[]) => {
        const last = added.current;
        if (!last) return;
        if (notifications.includes(last.payload)) last.seen = true;
        else if (last.seen) {
          dismissed.current = last.sequence;
          added.current = null;
        }
      },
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
              id: noticeId(),
              type: 'info',
              title: 'Download canceled',
              message: `Leaving the library canceled ${dropped.join(', ')}. Nothing was downloaded.`,
              // Above the stack, so lasting failures cannot push it out of sight, and for
              // as long as it would have had there.
              pinned: true,
              duration: 5000,
            },
          });
      },
    };
  });

  // A page kept for the back button must not finish and download when it is shown again.
  useEffect(() => {
    const unwatch = queue.watch();
    window.addEventListener('pagehide', queue.leave);
    return () => {
      window.removeEventListener('pagehide', queue.leave);
      queue.leave();
      unwatch();
    };
  }, [queue]);

  useEffect(() => queue.reword(), [queue, options.known]);

  useEffect(() => queue.noticesShown(app.notifications), [queue, app.notifications]);

  const fact = isFact(snapshot.feedback) ? snapshot.feedback!.sequence : undefined;
  useEffect(() => {
    if (fact === undefined) return;
    const timer = window.setTimeout(() => queue.expire(fact), FACT_MS);
    return () => window.clearTimeout(timer);
  }, [queue, fact]);

  return { ...queue, snapshot };
}
