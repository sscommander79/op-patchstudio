import { SLICE_LIMITS } from '../../utils/audioSlicing';
import { LISTENING } from './listening';
import { RECORDING_LIMITS } from './captureSession';

/** The recorder may deliver stereo whatever the device reports, so space is planned for stereo. */
const BYTES_PER_FRAME = 2 * 4;
const HEADER = 24;
const MAX_CAPTURE_SECONDS = 20;
const MIN_CAPTURE_SECONDS = 1;
/** The lowest rate the recorder supports, where every take is smallest. */
const LOWEST_RATE = 8_000;

export interface AutoSampleTiming {
  holdSeconds: number;
  tailSeconds: number;
  /** Recording runs while the first audio is awaited, so this can become part of the take. */
  readinessTimeoutSeconds: number;
}
const overheadSeconds = (readinessTimeoutSeconds: number) =>
  Math.max(LISTENING.takeOverheadSeconds, readinessTimeoutSeconds + LISTENING.lateTimerSeconds);
/** The longest one take can become. The recorder itself enforces it, so the plan below holds. */
export function autoSampleTakeSeconds(timing: AutoSampleTiming) {
  return Math.min(
    MAX_CAPTURE_SECONDS,
    Math.max(
      MIN_CAPTURE_SECONDS,
      timing.holdSeconds + timing.tailSeconds + overheadSeconds(timing.readinessTimeoutSeconds),
    ),
  );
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
  /** Leave it out while unknown: then only what no supported rate allows is refused. */
  sampleRate?: number;
  /** Takes in review, as the recorder counts them: twice the PCM plus a header, per take. */
  retained: { count: number; bytes: number };
  /** The part of `retained` that a successful retry replaces. */
  replacedBytes?: number;
  checkBytes: number;
  project?: ProjectAudioUse;
}

/**
 * The longest take, in seconds, for which every note can be both recorded and applied.
 *
 * Four limits apply, and the strictest one decides:
 * 1. the recorder needs five full-length copies for the last note while all others are in review;
 * 2. Apply counts three copies of every take in the tray, while the sound check stays in memory;
 * 3. the project may hold 128 MiB of decoded audio;
 * 4. the portable project may take 256 MiB, with two copies of every take.
 */
function longestTake(budget: AutoSampleBudget) {
  const { notes, sampleRate = LOWEST_RATE, retained, checkBytes } = budget,
    owned = RECORDING_LIMITS.ownedBytes,
    limits = [
      (owned - retained.bytes - checkBytes - (notes - 1) * HEADER - 2 * HEADER) / (2 * notes + 3),
    ];
  if (budget.purpose === 'range') {
    const replaced = budget.replacedBytes ?? 0,
      kept = retained.count - (replaced ? 1 : 0),
      keptPcm = Math.max(0, retained.bytes - replaced - kept * HEADER) / 2,
      total = kept + notes,
      project = budget.project ?? { decodedBytes: 0, archiveBytes: 0, samples: 0 };
    limits.push(
      (owned - checkBytes - 2 * HEADER * total - 3 * keptPcm) / (3 * notes),
      (SLICE_LIMITS.projectDecodedBytes - project.decodedBytes - HEADER * total - keptPcm) / notes,
      (SLICE_LIMITS.projectStoredBytes - project.archiveBytes - 2 * HEADER * total - 2 * keptPcm) /
        (2 * notes),
    );
  }
  const strictest = Math.min(...limits);
  return {
    seconds: Math.max(0, Math.floor(strictest / BYTES_PER_FRAME) / sampleRate),
    projectIsFull: limits.indexOf(strictest) >= 2,
  };
}

/** Why this recording must not start, naming the setting to lower; undefined when it fits. */
export function autoSampleRefusal(budget: AutoSampleBudget): string | undefined {
  const check = budget.purpose === 'check';
  if (!check && budget.retained.count + budget.notes > RECORDING_LIMITS.takes)
    return 'The review tray does not have room for this range. Add or remove the takes in review, or record fewer notes.';
  if (
    !check &&
    (budget.project?.samples ?? 0) + budget.retained.count + budget.notes >
      SLICE_LIMITS.projectSamples
  )
    return 'The project does not have room for this many more samples. Remove unused samples, or record fewer notes.';
  const needed = autoSampleTakeSeconds(budget),
    { seconds: longest, projectIsFull } = longestTake(budget);
  if (needed <= longest) return undefined;
  const { sampleRate, holdSeconds, tailSeconds, readinessTimeoutSeconds } = budget,
    tenths = (value: number) => Math.floor(value * 10 + 1e-6) / 10,
    tail = tenths(longest - holdSeconds - overheadSeconds(readinessTimeoutSeconds)),
    readiness = tenths(longest - holdSeconds - tailSeconds - LISTENING.lateTimerSeconds),
    // Without a rate the space per second is a guess, so no number can be promised.
    lower = (name: string, from: number, to: number) =>
      `Lower ${name}${sampleRate === undefined ? '' : ` from ${from} to ${to} seconds`}`,
    advice: string[] = [];
  if (tail >= 0 && longest >= MIN_CAPTURE_SECONDS)
    advice.push(lower('Release tail', tailSeconds, tail));
  if (readiness >= LISTENING.takeOverheadSeconds - LISTENING.lateTimerSeconds)
    advice.push(lower('Audio readiness timeout', readinessTimeoutSeconds, readiness));
  if (!advice.length && longest >= MIN_CAPTURE_SECONDS + LISTENING.takeOverheadSeconds)
    advice.push('Lower Hold duration and Release tail');
  if (!check && budget.notes > 1) advice.push('record fewer notes by raising Note step');
  if (budget.retained.count) advice.push('add or remove the takes in review');
  if (projectIsFull) advice.push('remove audio from the project');
  if (!advice.length) advice.push('lower Release tail and Hold duration');
  const steps = advice
      .map((step, index) => (index ? step[0].toLowerCase() + step.slice(1) : step))
      .join(', or '),
    rate =
      sampleRate === undefined
        ? 'any supported input rate'
        : `the ${Number((sampleRate / 1000).toFixed(1))} kHz input rate`;
  return `${
    check
      ? 'The 256 MiB recording budget does not have room for a sound check'
      : `There is not enough space to record and add ${budget.notes === 1 ? 'this note' : `${budget.notes} notes`}`
  } at ${rate}. ${steps[0].toUpperCase()}${steps.slice(1)}.`;
}
