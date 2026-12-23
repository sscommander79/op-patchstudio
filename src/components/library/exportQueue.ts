/**
 * The whole state of the library's one-at-a-time exports, and the only way it changes.
 * Everything on screen (busy state, Cancel target, waiting rows, progress, feedback,
 * reports) is derived from this snapshot, so no message can outlive what it describes.
 */
import type { PresetSummary } from '../../utils/indexedDB';

export type Identity = Pick<PresetSummary, 'id' | 'name' | 'type' | 'createdAt'>;

export type Target =
  | { kind: 'preset'; preset: Identity }
  | { kind: 'selected'; presetIds: string[] }
  | { kind: 'collection'; collectionId: string; name: string };

export interface Attempt {
  id: number;
  target: Target;
}

export interface ActiveAttempt extends Attempt {
  controller: AbortController;
  cancelling: boolean;
  progress?: string;
  /** The target is what was actually read, so a list refresh no longer renames it. */
  resolved?: boolean;
}

/** What one attempt left behind. Kept until a new request is made on an idle page. */
export interface Report {
  attempt: number;
  warnings: string[];
  error?: string;
  /** Once finished without an error: what happened, naming the export. */
  line?: string;
}

export type Result =
  | { outcome: 'done' | 'canceled'; line: string }
  | { outcome: 'failed'; error: string };

/** The latest thing worth telling. Its words are derived from the current snapshot. */
type Notice =
  | { kind: 'queued' | 'duplicate-waiting' | 'duplicate-active' | 'canceling'; attempt: number }
  | { kind: 'canceled-waiting' | 'gone'; targets: Target[] }
  | { kind: 'handover'; attempt: number; finished: Target; outcome: Result['outcome'] };

export interface QueueState {
  active: ActiveAttempt | null;
  waiting: Attempt[];
  reports: Report[];
  feedback: (Notice & { sequence: number }) | null;
  lastAttempt: number;
  sequence: number;
  /** Whose live region says the latest change: the status line's or the queue notice's. */
  speaking: 'status' | 'feedback';
}

export type QueueEvent =
  | { type: 'request'; target: Target }
  | { type: 'cancel'; attempt: number }
  | { type: 'progress'; attempt: number; progress: string }
  | { type: 'resolve'; attempt: number; target: Target }
  | { type: 'warn'; attempt: number; warnings: string[] }
  | { type: 'settle'; attempt: number; result: Result }
  /** Deleted here. */
  | { type: 'gone'; presetIds: string[] }
  /** A fresh read of the library: new names, and anything waiting and not in it is gone. */
  | { type: 'present'; presets: Identity[] }
  /** One preset was read again after an update here: its name may be newer. */
  | { type: 'renamed'; preset: Identity }
  /** A message about something that happened has been up long enough. */
  | { type: 'expire'; sequence: number }
  | { type: 'leave' };

export const emptyQueue: QueueState = {
  active: null,
  waiting: [],
  reports: [],
  feedback: null,
  lastAttempt: 0,
  sequence: 0,
  speaking: 'status',
};

const presetId = (target: Target) => (target.kind === 'preset' ? target.preset.id : undefined);

const start = (attempt: Attempt): ActiveAttempt => ({
  ...attempt,
  controller: new AbortController(),
  cancelling: false,
});

function tell(state: QueueState, notice: Notice): QueueState {
  const sequence = state.sequence + 1;
  return { ...state, sequence, feedback: { ...notice, sequence }, speaking: 'feedback' };
}

function updateReport(state: QueueState, attempt: number, change: (report: Report) => Report) {
  return state.reports.map((report) => (report.attempt === attempt ? change(report) : report));
}

function drop(state: QueueState, gone: (id: string) => boolean): QueueState {
  const removed = state.waiting.filter((item) => gone(presetId(item.target) ?? ''));
  if (!removed.length) return state;
  return tell(
    { ...state, waiting: state.waiting.filter((item) => !removed.includes(item)) },
    { kind: 'gone', targets: removed.map((item) => item.target) },
  );
}

function request(state: QueueState, target: Target): QueueState {
  const id = state.lastAttempt + 1;
  const { active } = state;
  if (!active)
    return {
      ...state,
      lastAttempt: id,
      active: start({ id, target }),
      reports: [{ attempt: id, warnings: [] }],
      feedback: null,
      speaking: 'status',
    };
  // Only single downloads wait; the batch buttons are disabled meanwhile.
  if (target.kind !== 'preset') return state;
  const wanted = target.preset.id;
  if (presetId(active.target) === wanted && !active.cancelling)
    return tell(state, { kind: 'duplicate-active', attempt: active.id });
  const queued = state.waiting.find((item) => presetId(item.target) === wanted);
  if (queued) return tell(state, { kind: 'duplicate-waiting', attempt: queued.id });
  return tell(
    { ...state, lastAttempt: id, waiting: [...state.waiting, { id, target }] },
    { kind: 'queued', attempt: id },
  );
}

/** Settling and starting the next export is one transition. */
function settle(state: QueueState, attempt: number, result: Result): QueueState {
  const { active } = state;
  if (active?.id !== attempt) return state;
  const reports = updateReport(state, attempt, (report) =>
    result.outcome === 'failed'
      ? { ...report, error: result.error }
      : { ...report, line: result.line },
  );
  const [next, ...waiting] = state.waiting;
  if (!next) {
    // Facts stay true on an idle page; promises and progress do not.
    const feedback = isFact(state.feedback) ? state.feedback : null;
    return { ...state, active: null, reports, feedback, speaking: 'status' };
  }
  return tell(
    {
      ...state,
      active: start(next),
      waiting,
      reports: [...reports, { attempt: next.id, warnings: [] }],
    },
    { kind: 'handover', attempt: next.id, finished: active.target, outcome: result.outcome },
  );
}

/** Something that happened, rather than something still going on or still to come. */
export function isFact(feedback: QueueState['feedback']): boolean {
  return feedback?.kind === 'canceled-waiting' || feedback?.kind === 'gone';
}

/** New names for waiting exports and for a running one that has not been read yet. */
function rename(state: QueueState, fresh: ReadonlyMap<string, Identity>): QueueState {
  const renamed = <A extends Attempt>(item: A): A => {
    const { target } = item;
    const preset = target.kind === 'preset' ? fresh.get(target.preset.id) : undefined;
    if (target.kind !== 'preset' || !preset) return item;
    const { name, type, createdAt } = target.preset;
    return preset.name === name && preset.type === type && preset.createdAt === createdAt
      ? item
      : { ...item, target: { kind: 'preset', preset } };
  };
  const active = state.active && !state.active.resolved ? renamed(state.active) : state.active;
  const waiting = state.waiting.map(renamed);
  return active === state.active && waiting.every((item, i) => item === state.waiting[i])
    ? state
    : { ...state, active, waiting };
}

export function transition(state: QueueState, event: QueueEvent): QueueState {
  const { active } = state;
  /** Late callbacks from a canceled or replaced attempt change nothing. */
  const owns = (attempt: number) => active?.id === attempt && !active.cancelling;
  switch (event.type) {
    case 'request':
      return request(state, event.target);
    case 'cancel': {
      if (active?.id === event.attempt)
        return active.cancelling
          ? state
          : tell(
              { ...state, active: { ...active, cancelling: true } },
              { kind: 'canceling', attempt: active.id },
            );
      const item = state.waiting.find((waiting) => waiting.id === event.attempt);
      if (!item) return state;
      return tell(
        { ...state, waiting: state.waiting.filter((waiting) => waiting !== item) },
        { kind: 'canceled-waiting', targets: [item.target] },
      );
    }
    case 'progress':
      return owns(event.attempt)
        ? { ...state, active: { ...active!, progress: event.progress }, speaking: 'status' }
        : state;
    case 'resolve':
      return active?.id === event.attempt
        ? { ...state, active: { ...active, target: event.target, resolved: true } }
        : state;
    case 'warn':
      return owns(event.attempt)
        ? {
            ...state,
            reports: updateReport(state, event.attempt, (report) => ({
              ...report,
              warnings: [...report.warnings, ...event.warnings],
            })),
          }
        : state;
    case 'settle':
      return settle(state, event.attempt, event.result);
    case 'gone':
      return drop(state, (id) => event.presetIds.includes(id));
    case 'present': {
      const fresh = new Map(event.presets.map((preset) => [preset.id, preset]));
      return drop(rename(state, fresh), (id) => !fresh.has(id));
    }
    case 'renamed':
      return rename(state, new Map([[event.preset.id, event.preset]]));
    case 'expire':
      return state.feedback?.sequence === event.sequence ? { ...state, feedback: null } : state;
    case 'leave':
      return { ...emptyQueue, lastAttempt: state.lastAttempt, sequence: state.sequence };
  }
}

const TYPE_LABELS = { drum: 'Drum', multisample: 'Multisample' } as const;

/** The type, plus when it was saved (and a short id) if another preset shares name and type. */
export function presetDetail(preset: Identity, known: readonly Identity[]): string {
  const savedAt = (item: Identity) => new Date(item.createdAt).toLocaleString();
  const twins = known.filter(
    (other) => other.id !== preset.id && other.name === preset.name && other.type === preset.type,
  );
  if (!twins.length) return TYPE_LABELS[preset.type];
  const detail = `${TYPE_LABELS[preset.type]}, saved ${savedAt(preset)}`;
  const sameTime = twins.filter((other) => savedAt(other) === savedAt(preset));
  if (!sameTime.length) return detail;
  let length = 4;
  while (
    length < preset.id.length &&
    sameTime.some((other) => other.id.endsWith(preset.id.slice(-length)))
  )
    length++;
  return `${detail}, ID ${preset.id.slice(-length)}`;
}

/** Empty unless another preset has this name, so ordinary messages stay short. */
function nameQualifier(preset: Identity, known: readonly Identity[]): string {
  return known.some((other) => other.id !== preset.id && other.name === preset.name)
    ? ` (${presetDetail(preset, known)})`
    : '';
}

/** How a sentence names an export. */
export function quotedTarget(target: Target, known: readonly Identity[]): string {
  if (target.kind === 'selected') return 'the selected presets';
  if (target.kind === 'collection') return `the “${target.name}” collection`;
  return `“${target.preset.name}”${nameQualifier(target.preset, known)}`;
}

/** How warnings, errors and finished lines are headed. */
export function reportLabel(target: Target, known: readonly Identity[]): string {
  if (target.kind === 'selected') return 'Selected presets';
  if (target.kind === 'collection') return `Collection “${target.name}”`;
  return `${target.preset.name}${nameQualifier(target.preset, known)}`;
}

const OUTCOMES = { done: 'download requested', canceled: 'canceled' } as const;

export interface FeedbackMessage {
  title: string;
  message: string;
}

/** The current feedback in words, or nothing once it has stopped being true. */
export function describeFeedback(
  state: QueueState,
  name: (target: Target) => string,
  label: (target: Target) => string = (target) => reportLabel(target, []),
): FeedbackMessage | null {
  const { feedback, active, waiting } = state;
  if (!feedback) return null;
  const say = (title: string, message: string) => ({ title, message });
  switch (feedback.kind) {
    case 'queued':
    case 'duplicate-waiting': {
      const index = waiting.findIndex((item) => item.id === feedback.attempt);
      if (index < 0) return null;
      const subject = name(waiting[index].target);
      if (feedback.kind === 'duplicate-waiting')
        return say('Download waiting', `${subject} is already waiting to download.`);
      const when =
        index === 0 ? 'when the current export finishes' : 'after the downloads ahead of it';
      return say('Download waiting', `${subject} will download ${when}.`);
    }
    case 'duplicate-active':
      if (active?.id !== feedback.attempt || active.cancelling) return null;
      return say(
        'Already downloading',
        `${name(active.target)} is already being prepared. It will download once.`,
      );
    case 'canceling':
      if (active?.id !== feedback.attempt) return null;
      return say('Canceling export', `Canceling ${name(active.target)}.`);
    case 'canceled-waiting':
      return say(
        'Waiting download canceled',
        `Canceled the waiting download of ${feedback.targets.map(name).join(', ')}.`,
      );
    case 'gone': {
      const verb = feedback.targets.length === 1 ? 'is' : 'are';
      return say(
        'Removed from queue',
        `${feedback.targets.map(name).join(', ')} ${verb} no longer in the library and will not be downloaded.`,
      );
    }
    case 'handover':
      if (active?.id !== feedback.attempt) return null;
      // A failure has its own alert naming it, so it is not said again here.
      return say(
        'Starting waiting download',
        `${
          feedback.outcome === 'failed'
            ? ''
            : `${label(feedback.finished)}: ${OUTCOMES[feedback.outcome]}. `
        }Starting the waiting download of ${name(active.target)}.`,
      );
  }
}
