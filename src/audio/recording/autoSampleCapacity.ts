import { SLICE_LIMITS } from '../../utils/audioSlicing';
import { LISTENING } from './listening';
import { RECORDING_LIMITS } from './captureSession';

/** The recorder may deliver stereo whatever the device reports, so space is planned for stereo. */
const BYTES_PER_FRAME = 2 * 4;
const HEADER = 24;
const GREATEST_NOTE_STEP = 127;
/**
 * No suggestion makes a note shorter than this. Instruments were heard up to 0.05 s after their
 * note was sent. The rest holds the attack and a dozen cycles of the lowest piano note.
 */
const SHORTEST_NOTE_SECONDS = 0.5;

export interface AutoSampleTiming {
  holdSeconds: number;
  tailSeconds: number;
}
/** The longest one take can become. The recorder itself enforces it, so the plan below holds. */
export function autoSampleTakeSeconds({ holdSeconds, tailSeconds }: AutoSampleTiming) {
  return holdSeconds + tailSeconds + LISTENING.takeOverheadSeconds;
}

/** Audio the project already holds, in the terms the project limits use. */
export interface ProjectAudioUse {
  decodedBytes: number;
  archiveBytes: number;
  samples: number;
}
export interface AutoSampleBudget extends AutoSampleTiming {
  /** A sound check is kept in memory but never applied. */
  purpose: 'range' | 'check';
  notes: number;
  /**
   * The settings that gave these notes, or that they are pads of a drum kit, whose number is a
   * setting itself, or pads that are chosen one by one. Without them no advice about the range is
   * given.
   */
  range?: { startNote: number; endNote: number; step: number } | 'pads' | 'chosen-pads';
  /** Leave it out while unknown: then only what holds at every rate is checked. */
  sampleRate?: number;
  /** Takes in review, as the recorder counts them: twice the PCM plus a header, per take. */
  retained: { count: number; bytes: number };
  /**
   * Given when this is a retry that replaces one take: the part of `retained` which that take uses.
   * It stays in memory until the retry has succeeded, but its place in the tray is free for it.
   */
  replacedBytes?: number;
  checkBytes: number;
  project?: ProjectAudioUse;
  /** The takes become a preset of their own, and go neither to review nor to the project. */
  asPreset?: boolean;
  /** How many more zones the instrument can take. Leave it out while unknown. */
  freeZones?: number;
}
const EMPTY_PROJECT: ProjectAudioUse = { decodedBytes: 0, archiveBytes: 0, samples: 0 };
/** Takes that are in review next to the new ones. */
const keptTakes = ({ retained, replacedBytes }: AutoSampleBudget) =>
  Math.max(0, retained.count - (replacedBytes === undefined ? 0 : 1));

/**
 * The longest take, in bytes of PCM, for which every note can be both recorded and applied.
 *
 * Four limits apply, and the strictest one decides:
 * 1. the recorder needs five full-length copies for the last note while all others are in review;
 * 2. Apply counts three copies of every take in the tray, while the sound check stays in memory.
 *    Saving takes as a preset has as many, and one more of the take that it is at;
 * 3. the project may hold 128 MiB of decoded audio;
 * 4. the portable project may take 256 MiB, with two copies of every take.
 */
function longestTakeBytes(budget: AutoSampleBudget) {
  const { notes, retained, checkBytes, project = EMPTY_PROJECT } = budget,
    owned = RECORDING_LIMITS.ownedBytes,
    recorder =
      (owned - retained.bytes - checkBytes - (notes - 1) * HEADER - 2 * HEADER) / (2 * notes + 3);
  if (budget.purpose === 'check') return recorder;
  const replaced = budget.replacedBytes ?? 0,
    kept = keptTakes(budget),
    keptPcm = Math.max(0, retained.bytes - replaced - kept * HEADER) / 2,
    total = kept + notes,
    extra = budget.asPreset ? 1 : 0;
  return Math.min(
    recorder,
    (owned - checkBytes - (2 * total + extra) * HEADER - 3 * keptPcm) / (3 * notes + extra),
    (SLICE_LIMITS.projectDecodedBytes - project.decodedBytes - HEADER * total - keptPcm) / notes,
    (SLICE_LIMITS.projectStoredBytes - project.archiveBytes - 2 * HEADER * total - 2 * keptPcm) /
      (2 * notes),
  );
}

/** The one admission check. Every suggestion below is replayed through it before it is made. */
function obstacle(budget: AutoSampleBudget): 'tray' | 'project' | 'space' | undefined {
  const { purpose, notes, sampleRate } = budget,
    kept = keptTakes(budget);
  if (purpose === 'range') {
    if (kept + notes > RECORDING_LIMITS.takes) return 'tray';
    if ((budget.project?.samples ?? 0) + kept + notes > SLICE_LIMITS.projectSamples)
      return 'project';
  }
  const needed =
    sampleRate === undefined
      ? 0
      : Math.ceil(autoSampleTakeSeconds(budget) * sampleRate) * BYTES_PER_FRAME;
  return needed > longestTakeBytes(budget) ? 'space' : undefined;
}
const fits = (budget: AutoSampleBudget) => obstacle(budget) === undefined;

/** The greatest value below `from`, in steps, that passes. */
function greatest(from: number, step: number, least: number, accepted: (value: number) => boolean) {
  for (let count = Math.ceil(from / step) - 1; count * step >= least; count -= 1) {
    const value = Number((count * step).toFixed(1));
    if (accepted(value)) return value;
  }
  return undefined;
}

/** Lower the tail alone if that is enough, or else hold and tail in proportion. */
function shorter(budget: AutoSampleBudget) {
  const { holdSeconds, tailSeconds } = budget,
    tail = greatest(
      tailSeconds,
      0.1,
      0,
      (value) =>
        holdSeconds + value >= SHORTEST_NOTE_SECONDS && fits({ ...budget, tailSeconds: value }),
    );
  if (tail !== undefined) return `lower Release tail from ${tailSeconds} to ${tail} seconds`;
  const scaled = (share: number) => ({
      holdSeconds: Math.floor(holdSeconds * share * 10) / 10,
      tailSeconds: Math.floor(tailSeconds * share * 10) / 10,
    }),
    percent = greatest(100, 1, 0, (value) => {
      const timing = scaled(value / 100);
      return (
        timing.holdSeconds > 0 &&
        timing.holdSeconds + timing.tailSeconds >= SHORTEST_NOTE_SECONDS &&
        fits({ ...budget, ...timing })
      );
    });
  if (percent === undefined) return undefined;
  const to = scaled(percent / 100),
    hold = `lower Hold duration from ${holdSeconds} to ${to.holdSeconds} seconds`;
  return tailSeconds > 0
    ? `${hold} and Release tail from ${tailSeconds} to ${to.tailSeconds} seconds`
    : hold;
}

/** How to get at most this many notes from the range. A large enough step may not exist. */
function smallerRange(range: NonNullable<AutoSampleBudget['range']>, most: number) {
  if (range === 'pads') return 'lowering Number of pads';
  if (range === 'chosen-pads') return 'leaving pads out';
  const { startNote, endNote } = range;
  const fewestNotes = Math.floor((endNote - startNote) / GREATEST_NOTE_STEP) + 1;
  return fewestNotes <= most ? 'raising Note step' : 'lowering End note';
}

/** The most notes that fit when nothing else changes, if the range is the user's to change. */
function fewerNotes(budget: AutoSampleBudget) {
  if (budget.purpose !== 'range' || !budget.range) return undefined;
  const most = greatest(budget.notes, 1, 1, (value) => fits({ ...budget, notes: value }));
  return most === undefined
    ? undefined
    : `record at most ${most} at a time by ${smallerRange(budget.range, most)}`;
}

/** What the user can do about a refusal. Each entry is enough on its own. */
function remedies(budget: AutoSampleBudget): string[] {
  const { retained, project = EMPTY_PROJECT } = budget,
    found: string[] = [],
    emptyTray = { retained: { count: 0, bytes: 0 }, replacedBytes: undefined },
    emptyProject = { project: EMPTY_PROJECT },
    pcm = Math.max(0, retained.bytes - retained.count * HEADER) / 2,
    added = {
      ...emptyTray,
      project: {
        decodedBytes: project.decodedBytes + pcm + HEADER * retained.count,
        archiveBytes: project.archiveBytes + 2 * pcm + 2 * HEADER * retained.count,
        samples: project.samples + retained.count,
      },
    },
    // The next recording needs a zone as well.
    zoneLeft = (budget.freeZones ?? Infinity) > retained.count,
    timing = shorter(budget),
    fewer = fewerNotes(budget);
  if (timing) found.push(timing);
  if (fewer) found.push(fewer);
  if (retained.count) {
    if (zoneLeft && fits({ ...budget, ...added })) found.push('add or remove the takes in review');
    else if (fits({ ...budget, ...emptyTray })) found.push('remove the takes in review');
  }
  if (fits({ ...budget, ...emptyProject })) found.push('remove audio from the project');
  if (found.length) return found;
  // No single step is enough, so say what to remove first, and what to change after that.
  const emptied = { ...budget, ...emptyTray, ...emptyProject },
    remove = [
      ...(retained.count ? ['the takes in review'] : []),
      ...(project.samples || project.decodedBytes ? ['audio from the project'] : []),
    ].join(' and '),
    enough = fits(emptied),
    change = enough ? undefined : (shorter(emptied) ?? fewerNotes(emptied));
  // Half a way out would only be refused again.
  if (!enough && !change) return [];
  return remove || change
    ? [[...(remove ? [`remove ${remove}`] : []), ...(change ? [change] : [])].join(', and ')]
    : [];
}

/** Why this recording must not start, and what to change; undefined when it fits. */
export function autoSampleRefusal(budget: AutoSampleBudget): string | undefined {
  const reason = obstacle(budget);
  if (!reason) return undefined;
  const { purpose, notes, sampleRate, retained, asPreset } = budget,
    range = notes === 1 ? 'this note' : `${notes} notes`,
    problem = {
      tray: asPreset
        ? `The recorder does not have room for ${range} next to the takes in review`
        : `The review tray does not have room for ${range}`,
      project: `The project does not have room for the samples of ${range}`,
      space: `${
        purpose === 'check'
          ? 'The 256 MiB recording budget does not have room for a sound check'
          : `There is not enough space to record ${asPreset ? '' : 'and add '}${range}`
      }${sampleRate === undefined ? '' : ` at the ${Number((sampleRate / 1000).toFixed(1))} kHz input rate`}`,
    }[reason];
  if (sampleRate === undefined) {
    // How much space a take needs is not known yet, so no way out can be promised here.
    const inProject = budget.project?.samples ?? 0,
      users = [
        ...(retained.count ? ['takes in review'] : []),
        ...(purpose === 'range' && inProject ? ['audio from the project'] : []),
      ].join(' or '),
      known = {
        tray: `: it holds at most ${RECORDING_LIMITS.takes} takes and has ${keptTakes(budget)} now.`,
        project: `: it holds at most ${SLICE_LIMITS.projectSamples} samples, and there are ${inProject + keptTakes(budget)} now, counting the takes in review.`,
        space: `, whatever the input rate.${users ? ` Remove ${users} first.` : ''}`,
      }[reason];
    return `${problem}${known} Whether recordings also fit by size is checked once the audio input is open.`;
  }
  const steps = remedies(budget).join(', or ');
  return steps ? `${problem}. ${steps[0].toUpperCase()}${steps.slice(1)}.` : `${problem}.`;
}
