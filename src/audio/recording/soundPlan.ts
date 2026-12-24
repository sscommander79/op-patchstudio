/** Several sounds of one instrument that are recorded one after another, and what they may be. */
import { getInvalidPresetNameChars } from '../../utils/audio';
import {
  PRESET_NAME_LENGTH,
  cleanPresetName,
  ownFolderStem,
  presetNameKey,
} from '../../utils/presetNames';
import { autoSampleRefusal, type AutoSampleBudget } from './autoSampleCapacity';
import { validateAutoSampleSettings, type AutoSampleSettings } from './autoSampler';

export const SOUND_PLAN_LIMITS = {
  fewestSounds: 2,
  mostSounds: 16,
  /** What an instrument gets to load a sound after a program change, before it is played. */
  usualLoadingSeconds: 2,
  mostLoadingSeconds: 30,
} as const;

/** A sound as MIDI selects it. Programs are counted from 1 here, and from 0 in the message. */
export interface SoundProgram {
  program: number;
  bankMsb?: number;
  bankLsb?: number;
}
/** `hand`: the user changes the sound on the instrument, and the run waits for that. */
export type SoundPlan =
  | {
      changeBy: 'program';
      loadingSeconds: number;
      sounds: ReadonlyArray<{ name: string } & SoundProgram>;
    }
  | { changeBy: 'hand'; sounds: ReadonlyArray<{ name: string }> };

export interface SoundPlanProblem {
  /** The place of the sound in the list, from 0. Without it the problem is with the whole run. */
  sound?: number;
  field:
    | 'count'
    | 'name'
    | 'program'
    | 'bankMsb'
    | 'bankLsb'
    | 'loading'
    | 'range'
    | 'space'
    | 'output'
    | 'input';
  message: string;
}
/** What is in memory next to the sound that is recorded, and the input rate once it is known. */
export type SoundSpace = Partial<
  Pick<AutoSampleBudget, 'retained' | 'checkBytes' | 'sampleRate'>
> & {
  /** How many notes are still to be recorded, when that is not the whole range. */
  notes?: number;
};

/**
 * Why there is no room for one sound. Each one is saved and let go before the next, so their number
 * does not matter. The project does not either: the presets are not added to it.
 */
export function soundSpaceRefusal(
  settings: AutoSampleSettings,
  { notes, retained = { count: 0, bytes: 0 }, checkBytes = 0, sampleRate }: SoundSpace = {},
): string | undefined {
  const all = validateAutoSampleSettings(settings).length;
  return autoSampleRefusal({
    purpose: 'range',
    notes: notes ?? all,
    range: notes === undefined || notes === all ? settings : undefined,
    sampleRate,
    holdSeconds: settings.holdSeconds,
    tailSeconds: settings.tailSeconds,
    retained,
    checkBytes,
    asPreset: true,
  });
}

const whole = (value: number, least: number, most: number) =>
  Number.isInteger(value) && value >= least && value <= most;
const BANKS = [
  ['bankMsb', 'Bank MSB'],
  ['bankLsb', 'Bank LSB'],
] as const;

const cleaned = <T extends { name: string }>(sounds: readonly T[]) =>
  sounds.map((sound) => ({ ...sound, name: cleanPresetName(sound.name) }));
/**
 * A copy of the plan with the names that its presets get. Only such names can be compared: a folder
 * is cut at a length and leaves out what it cannot have, and extra spaces would change both.
 */
export const cleanSoundPlan = (plan: SoundPlan): SoundPlan =>
  plan.changeBy === 'program'
    ? { ...plan, sounds: cleaned(plan.sounds) }
    : { ...plan, sounds: cleaned(plan.sounds) };

function nameProblem(clean: string, position: number): string | undefined {
  const invalid = getInvalidPresetNameChars(clean);
  if (!clean) return `Give sound ${position} a name.`;
  if (invalid.length)
    return `The name of sound ${position} has characters that the OP-XY cannot use: ${invalid.join(' ')} Use letters, digits, spaces and # - ( ) .`;
  if (!/[a-z0-9]/i.test(clean))
    return `The name of sound ${position} needs at least one letter or a digit.`;
  if (ownFolderStem(clean) === undefined)
    return `Sound ${position} cannot be called “${clean}”, because computers reserve that name. Put another word in front of it.`;
  if (clean.length > PRESET_NAME_LENGTH)
    return `The name of sound ${position} has ${clean.length} characters. It can have at most ${PRESET_NAME_LENGTH}.`;
  return undefined;
}

/** Everything that must be put right before a run. Nothing is sent while this is not empty. */
export function soundPlanProblems(
  raw: SoundPlan,
  settings: AutoSampleSettings,
  space?: SoundSpace,
): SoundPlanProblem[] {
  const plan = cleanSoundPlan(raw),
    problems: SoundPlanProblem[] = [],
    { fewestSounds, mostSounds, mostLoadingSeconds } = SOUND_PLAN_LIMITS,
    count = plan.sounds.length;
  if (count < fewestSounds || count > mostSounds)
    problems.push({
      field: 'count',
      message: `List ${fewestSounds} to ${mostSounds} sounds. There ${count === 1 ? 'is' : 'are'} ${count} now.`,
    });
  const names = new Map<string, number>(),
    programs = new Map<string, number>();
  plan.sounds.forEach(({ name }, sound) => {
    const wrong = nameProblem(name, sound + 1),
      key = presetNameKey(name),
      twin = names.get(key);
    if (wrong) problems.push({ sound, field: 'name', message: wrong });
    else if (twin !== undefined)
      problems.push({
        sound,
        field: 'name',
        message: `Sounds ${twin + 1} and ${sound + 1} have the same name. Capital letters, extra spaces and dots at the end make no difference.`,
      });
    else names.set(key, sound);
    if (plan.changeBy !== 'program') return;
    const { program, ...banks } = plan.sounds[sound];
    let valid = whole(program, 1, 128);
    if (!valid)
      problems.push({
        sound,
        field: 'program',
        message: `The program of sound ${sound + 1} must be a whole number from 1 to 128.`,
      });
    for (const [field, label] of BANKS)
      if (banks[field] !== undefined && !whole(banks[field], 0, 127)) {
        valid = false;
        problems.push({
          sound,
          field,
          message: `${label} of sound ${sound + 1} must be a whole number from 0 to 127.`,
        });
      }
    if (!valid) return;
    const selection = [program, banks.bankMsb, banks.bankLsb].join('/'),
      other = programs.get(selection);
    if (other === undefined) programs.set(selection, sound);
    else
      problems.push({
        sound,
        field: 'program',
        message: `“${plan.sounds[other].name}” and “${name}” select the same program, so both would record the same sound.`,
      });
  });
  if (plan.changeBy === 'program') {
    // An instrument stays in the bank that was selected last, also for a sound that names none.
    for (const [field, label] of BANKS) {
      const missing = plan.sounds.findIndex((sound) => sound[field] === undefined);
      if (missing >= 0 && plan.sounds.some((sound) => sound[field] !== undefined))
        problems.push({
          sound: missing,
          field,
          message: `Fill in ${label} for every sound or for none. Without it, sound ${missing + 1} could be played from the bank of another sound.`,
        });
    }
    const { loadingSeconds } = plan;
    if (!(loadingSeconds >= 0 && loadingSeconds <= mostLoadingSeconds))
      problems.push({
        field: 'loading',
        message: `Loading time must be 0 to ${mostLoadingSeconds} seconds.`,
      });
  }
  try {
    const refused = soundSpaceRefusal(settings, space);
    if (refused) problems.push({ field: 'space', message: refused });
  } catch (reason) {
    problems.push({
      field: 'range',
      message: reason instanceof Error ? reason.message : String(reason),
    });
  }
  return problems;
}

/** The complete MIDI messages that select a program, in the order in which they are sent. */
export function programMessages(
  { program, bankMsb, bankLsb }: SoundProgram,
  channel: number,
): number[][] {
  const control = 0xb0 | (channel - 1);
  return [
    ...(bankMsb === undefined ? [] : [[control, 0, bankMsb]]),
    ...(bankLsb === undefined ? [] : [[control, 32, bankLsb]]),
    [0xc0 | (channel - 1), program - 1],
  ];
}
