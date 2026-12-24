/**
 * The list of sounds, the run that is going on and the summary of the last one. They are kept here
 * because they outlive the recorder: a run still ends after the recorder was closed, and its
 * summary is there when the recorder is opened again.
 *
 * The list is remembered by the browser. A summary is not: its presets are in the library.
 */
import { createStore } from '../../utils/store';
import {
  startMultiSoundRun,
  type MultiSoundOutcome,
  type MultiSoundRun,
  type MultiSoundRunOptions,
  type SoundOutcome,
  type SoundRunProgress,
} from './multiSoundRun';
import {
  loadSoundList,
  planOf,
  storeSoundList,
  tooMany,
  withUnsaved,
  type SoundList,
  type SoundRow,
} from './soundList';

export interface RunningSounds {
  names: readonly string[];
  changeBy: SoundList['changeBy'];
  progress: SoundRunProgress;
  /** What has become of the sounds so far. */
  sounds: ReadonlyArray<SoundOutcome | undefined>;
  stopping: boolean;
  /** Why it is ending by itself. What it has reserved is given back a little later. */
  ending?: string;
  /** Whoever began it tells the reason, because nothing was sent to the instrument. */
  isRefusal?: boolean;
  /** `ending` was announced, with nothing in front of the recorder. */
  reasonTold?: boolean;
}
export interface SoundRunSummary {
  id: number;
  outcome: MultiSoundOutcome;
  /** The list as it was recorded. */
  rows: readonly SoundRow[];
  /** What was announced already of why it ended, while the run was still being cleaned up. */
  reasonTold?: string;
}
export interface SeveralSounds {
  /** Chosen instead of one sound. Every visit begins with one. */
  chosen: boolean;
  list: SoundList;
  running?: RunningSounds;
  summary?: SoundRunSummary;
  /** Goes up whenever a run may have put the instrument on another sound. */
  soundChanges: number;
  /**
   * Up to which of these changes the user has answered for the sound on the instrument, by
   * confirming it or with a new sound check. Kept for as long as the page, like the question.
   */
  answeredChanges: number;
}
export type SoundRunRequest = Omit<
  MultiSoundRunOptions,
  'plan' | 'onProgress' | 'onSound' | 'onSoundChange' | 'onEnding'
>;

const store = createStore<SeveralSounds>({
  chosen: false,
  list: loadSoundList(),
  soundChanges: 0,
  answeredChanges: 0,
});
const change = (values: Partial<SeveralSounds>) => store.set((now) => ({ ...now, ...values }));
const changeRunning = (values: Partial<RunningSounds>) =>
  store.set((now) => (now.running ? { ...now, running: { ...now.running, ...values } } : now));
/** An open library reads its presets again. */
export const refreshLibrary = () => window.dispatchEvent(new CustomEvent('library-refresh'));

let run: MultiSoundRun | undefined,
  stopped = false,
  lastRun = 0,
  /** The summary whose stuck note somebody has seen, or was told of. */
  toldOf = 0;

function changeList(next: (list: SoundList) => SoundList) {
  const list = next(store.get().list);
  change({ list });
  storeSoundList(list);
}

/** The list with the sounds that were not saved, whether or not it is too long then. */
export const listWithUnsaved = ({ list, summary }: SeveralSounds) =>
  summary
    ? withUnsaved(list, summary.rows, (index) => summary.outcome.sounds[index]?.status === 'saved')
    : list;

/**
 * Records the sounds of the list. `prepare` gets the recorder ready, and the run counts as running
 * from before that. Resolves when all is over, with the reasons when nothing was sent: then the
 * summary of the run before is still there.
 */
async function start(
  request: SoundRunRequest,
  prepare: () => Promise<void>,
): Promise<string[] | undefined> {
  const { running, list } = store.get();
  if (running) return undefined;
  const { rows, changeBy } = list,
    plan = planOf(list),
    names = plan.sounds.map(({ name }) => name.trim());
  stopped = false;
  change({
    running: {
      names,
      changeBy,
      progress: { step: 'opening-input', sound: 0 },
      sounds: names.map(() => undefined),
      stopping: false,
    },
  });
  let outcome: MultiSoundOutcome;
  try {
    await prepare();
    if (stopped)
      outcome = {
        status: 'stopped',
        reason: 'user',
        sounds: names.map((name) => ({ status: 'not-started', name })),
      };
    else {
      run = startMultiSoundRun({
        ...request,
        plan,
        onProgress: (progress) => changeRunning({ progress }),
        onEnding: (ending, isRefusal) => changeRunning({ ending, isRefusal }),
        onSoundChange: () => change({ soundChanges: store.get().soundChanges + 1 }),
        onSound: (index, sound) => {
          const sounds = store.get().running?.sounds.map((old, at) => (at === index ? sound : old));
          if (sounds) changeRunning({ sounds });
          if (sound.status === 'saved') refreshLibrary();
        },
      });
      outcome = await run.done;
    }
  } catch (reason) {
    // Only getting ready can fail like this. A run tells everything in its outcome.
    change({ running: undefined });
    return [reason instanceof Error ? reason.message : String(reason)];
  } finally {
    run = undefined;
  }
  if (outcome.status === 'refused') {
    change({ running: undefined });
    return outcome.problems.map(({ message }) => message);
  }
  const now = store.get().running,
    reasonTold = now?.reasonTold ? now.ending : undefined;
  change({ running: undefined, summary: { id: ++lastRun, outcome, rows, reasonTold } });
  return undefined;
}

export const severalSounds = {
  get: store.get,
  subscribe: store.subscribe,
  choose: (chosen: boolean) => change({ chosen }),
  changeList,
  changeRow: (key: string, values: Partial<Omit<SoundRow, 'key'>>) =>
    changeList((list) => ({
      ...list,
      rows: list.rows.map((row) => (row.key === key ? { ...row, ...values } : row)),
    })),
  start,
  /** Ends the run that is going on, if there is one. */
  stop: () => {
    if (!store.get().running) return;
    stopped = true;
    changeRunning({ stopping: true });
    void run?.stop();
  },
  soundChanged: () => run?.soundChanged(),
  /** The instrument is on the right sound again, up to this change or to the last one. */
  answerFor: (answeredChanges = store.get().soundChanges) => change({ answeredChanges }),
  /** Whoever listens has heard why the run is ending, so its summary does not say it again. */
  reasonTold: () => changeRunning({ reasonTold: true }),
  closeSummary: () => change({ summary: undefined }),
  /** Gives the sounds that were not saved back to the list, and shows it. False without room. */
  listUnsaved: () => {
    const list = listWithUnsaved(store.get());
    if (tooMany(list)) return false;
    changeList(() => list);
    change({ chosen: true });
    return true;
  },
  /** The result of something that was done to a saved sound of that summary, if it is still there. */
  changeSaved: (id: number, index: number, next: (sound: SoundOutcome) => SoundOutcome) =>
    store.set((now) => {
      if (now.summary?.id !== id) return now;
      const { outcome } = now.summary,
        sounds = outcome.sounds.map((sound, at) => (at === index ? next(sound) : sound));
      return { ...now, summary: { ...now.summary, outcome: { ...outcome, sounds } } };
    }),
  /** The summary is on the screen, and with it what it says about a note that may still sound. */
  stuckNoteSeen: () => {
    toldOf = store.get().summary?.id ?? toldOf;
  },
  /** What nobody has seen about a note that may still sound. It is given only once. */
  takeStuckNote: () => {
    const { summary } = store.get();
    if (!summary || summary.id <= toldOf) return undefined;
    toldOf = summary.id;
    return summary.outcome.stuckNote;
  },
};
