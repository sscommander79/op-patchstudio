import type { AppAction, AppState } from '../context/AppContext';
import { selectionAfter } from './multisampleZones';

export const HISTORY_ENTRY_LIMIT = 100;
export const HISTORY_ASSET_BYTES = 128 * 1024 * 1024;
const musicalKeys = [
  'drumSettings',
  'multisampleSettings',
  'drumSamples',
  'multisampleFiles',
  'importedDrumPreset',
  'importedMultisamplePreset',
  'midiNoteMapping',
] as const;
export type EditableProjectSnapshot = Pick<AppState, (typeof musicalKeys)[number]>;

/** The very objects that make up the editable project, to recognise it later without a copy. */
export function projectIdentity(state: EditableProjectSnapshot): EditableProjectSnapshot {
  const { drumSettings, multisampleSettings, drumSamples, multisampleFiles } = state;
  const { importedDrumPreset, importedMultisamplePreset, midiNoteMapping } = state;
  return {
    drumSettings,
    multisampleSettings,
    drumSamples,
    multisampleFiles,
    importedDrumPreset,
    importedMultisamplePreset,
    midiNoteMapping,
  };
}
/** Whether these parts of the project are still the very ones a background job read. */
export function matchesProject(
  state: EditableProjectSnapshot,
  expected: Partial<EditableProjectSnapshot>,
): boolean {
  return musicalKeys.every((key) => !(key in expected) || state[key] === expected[key]);
}

/** AudioBuffer and File are immutable assets. Editing audio must replace the asset;
 * the waveform peak cache also depends on this buffer-identity immutability contract. */
export function selectEditableProject(state: EditableProjectSnapshot): EditableProjectSnapshot {
  const cloneSample = <T extends { audioBuffer: AudioBuffer | null; file: File | null }>(
    s: T,
  ): T => {
    const { audioBuffer, file, ...metadata } = s;
    return { ...structuredClone(metadata), audioBuffer, file } as T;
  };
  return {
    drumSettings: structuredClone(state.drumSettings),
    multisampleSettings: structuredClone(state.multisampleSettings),
    drumSamples: state.drumSamples.map((s) => (s ? cloneSample(s) : s)),
    multisampleFiles: state.multisampleFiles.map(cloneSample),
    importedDrumPreset: structuredClone(state.importedDrumPreset),
    importedMultisamplePreset: structuredClone(state.importedMultisamplePreset),
    midiNoteMapping: state.midiNoteMapping,
  };
}
function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  // Distinct assets must never be mistaken for equal opaque objects.
  if (a instanceof Blob || b instanceof Blob || 'getChannelData' in a || 'getChannelData' in b)
    return false;
  const ak = Object.keys(a),
    bk = Object.keys(b);
  return (
    ak.length === bk.length &&
    ak.every(
      (k) =>
        Object.prototype.hasOwnProperty.call(b, k) &&
        equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
    )
  );
}
function sameProject(a: EditableProjectSnapshot, b: EditableProjectSnapshot) {
  return musicalKeys.every((k) => equal(a[k], b[k]));
}
function assets(project: EditableProjectSnapshot) {
  const found = new Map<object, number>();
  for (const sample of [...project.drumSamples, ...project.multisampleFiles]) {
    if (sample?.audioBuffer)
      found.set(
        sample.audioBuffer,
        sample.audioBuffer.length * sample.audioBuffer.numberOfChannels * 4,
      );
    if (sample?.file) found.set(sample.file, sample.file.size);
  }
  return found;
}
export function retainedAssetBytes(
  current: EditableProjectSnapshot,
  snapshots: EditableProjectSnapshot[],
): number {
  const live = assets(current),
    retained = new Map<object, number>();
  for (const snapshot of snapshots)
    for (const [asset, size] of assets(snapshot)) if (!live.has(asset)) retained.set(asset, size);
  return [...retained.values()].reduce((sum, n) => sum + n, 0);
}
export interface ProjectHistory {
  present: AppState;
  past: EditableProjectSnapshot[];
  future: EditableProjectSnapshot[];
  limited: boolean;
  group?: { token: string; before: EditableProjectSnapshot };
}
export function createHistory(state: AppState): ProjectHistory {
  return { present: state, past: [], future: [], limited: false };
}
function bound(h: ProjectHistory, byteLimit = HISTORY_ASSET_BYTES): ProjectHistory {
  const past = [...h.past],
    future = [...h.future];
  let group = h.group,
    limited = h.limited;
  const retained = () => [...past, ...future, ...(group ? [group.before] : [])];
  while (
    past.length + future.length + (group ? 1 : 0) > HISTORY_ENTRY_LIMIT ||
    retainedAssetBytes(h.present, retained()) > byteLimit
  ) {
    if (past.length) past.shift();
    else if (future.length) future.shift();
    else break;
    limited = true;
  }
  if (
    group &&
    (past.length + future.length + 1 > HISTORY_ENTRY_LIMIT ||
      retainedAssetBytes(h.present, retained()) > byteLimit)
  ) {
    group = undefined;
    limited = true;
  }
  return { ...h, past, future, group, limited };
}
function applySnapshot(state: AppState, snapshot: EditableProjectSnapshot): AppState {
  return {
    ...state,
    ...snapshot,
    selectedMultisample: selectionAfter(state, snapshot),
    sessionSaveStatus: state.sessionSaveStatus === 'saved' ? 'idle' : state.sessionSaveStatus,
  };
}
/** What adds or removes sounds, or arrives by itself. It is one step of Undo by itself, whatever is being moved at that moment. */
const OWN_STEPS: ReadonlySet<AppAction['type']> = new Set<AppAction['type']>([
  'COMMIT_PREPARED_IMPORTS',
  'COMMIT_PREPARED_SLICES',
  'COMMIT_PREPARED_RECORDINGS',
  'IMPORT_OP1_DRUM_PRESET',
  'COMMIT_STUDIO_SEED',
  'COMMIT_PRESET_IMPORT',
  'COMMIT_GUARDED_EDIT',
  'APPLY_WITHOUT_UNDO',
  'CLEAR_DRUM_SAMPLE',
  'CLEAR_ALL_DRUM_SAMPLES',
  'CLEAR_MULTISAMPLE_FILE',
  'CLEAR_ALL_MULTISAMPLE_FILES',
]);
/** A reset is several actions in one, and removes sounds with one of them. */
const isOwnStep = (action: AppAction): boolean =>
  OWN_STEPS.has(action.type) || (action.type === 'BATCH_EDIT' && action.payload.some(isOwnStep));
export function reduceHistory(
  h: ProjectHistory,
  action: AppAction,
  reduce: (s: AppState, a: AppAction) => AppState,
  // Small-limit test seam; production callers retain the unchanged 128 MiB policy.
  byteLimit = HISTORY_ASSET_BYTES,
): ProjectHistory {
  const boundHistory = (history: ProjectHistory) => bound(history, byteLimit);
  const finishGroup = (source: ProjectHistory): ProjectHistory => {
    if (!source.group) return source;
    const { before } = source.group;
    if (sameProject(before, source.present)) return boundHistory({ ...source, group: undefined });
    return boundHistory({
      ...source,
      past: [...source.past, before],
      future: [],
      group: undefined,
    });
  };
  if (action.type === 'BEGIN_EDIT') {
    if (h.group?.token === action.payload) return h;
    const settled = finishGroup(h);
    return boundHistory({
      ...settled,
      group: { token: action.payload, before: selectEditableProject(settled.present) },
    });
  }
  if (action.type === 'END_EDIT' || action.type === 'CANCEL_EDIT') {
    if (h.group?.token !== action.payload) return h;
    if (action.type === 'CANCEL_EDIT')
      return boundHistory({
        ...h,
        present: applySnapshot(h.present, h.group.before),
        group: undefined,
      });
    return finishGroup(h);
  }
  if (action.type === 'UNDO' || action.type === 'REDO') {
    const settled = finishGroup(h);
    const undo = action.type === 'UNDO',
      from = undo ? settled.past : settled.future;
    if (!from.length) return settled;
    const current = selectEditableProject(settled.present),
      snapshot = from[from.length - 1];
    return boundHistory({
      ...settled,
      present: applySnapshot(settled.present, snapshot),
      past: undo ? from.slice(0, -1) : [...settled.past, current],
      future: undo ? [...settled.future, current] : from.slice(0, -1),
      group: undefined,
    });
  }
  const next = reduce(h.present, action);
  if (action.type === 'RESTORE_SESSION') return createHistory(next);
  if (sameProject(h.present, next)) return { ...h, present: next };
  // What a held slider moves is undone to where it was taken, so its steps need no copy.
  if (h.group && !isOwnStep(action))
    return boundHistory({ ...h, present: applySnapshot(next, next) });
  const before = selectEditableProject(h.present);
  if (h.group) {
    const settled = finishGroup(h);
    return boundHistory({
      ...settled,
      present: applySnapshot(next, next),
      past: [...settled.past, before],
      future: [],
      // The slider may still be held. What it moves from now on is a change of its own.
      group: { token: h.group.token, before: selectEditableProject(next) },
    });
  }
  return boundHistory({
    ...h,
    present: applySnapshot(next, next),
    past: [...h.past, before],
    future: [],
  });
}

/** Predict whether the next operation's own snapshot can fit the existing asset budget.
 * Assumes no open edit group: the next operation records its own pre-edit snapshot. */
export function canRetainUndoSnapshot(
  before: EditableProjectSnapshot,
  after: EditableProjectSnapshot,
  byteLimit = HISTORY_ASSET_BYTES,
): boolean {
  return retainedAssetBytes(after, [before]) <= byteLimit;
}
