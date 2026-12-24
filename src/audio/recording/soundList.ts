/**
 * The list of sounds as the user types it. It holds texts, so that a number that cannot be used
 * stays as it was typed, and an empty field is no 0. `planOf` makes numbers of them.
 */
import { SOUND_PLAN_LIMITS, type SoundPlan, type SoundPlanProblem } from './soundPlan';

export interface SoundRow {
  /** Stays the same for as long as the sound is in the list. */
  key: string;
  name: string;
  program: string;
  bankMsb: string;
  bankLsb: string;
  /** The numbers that it began with. Whatever else is in it was typed. */
  given?: Pick<SoundRow, (typeof NUMBERS)[number]>;
}
export interface SoundList {
  changeBy: SoundPlan['changeBy'];
  loading: string;
  /** Whether banks are selected as well. Without it what is in their fields is not sent. */
  banks: boolean;
  rows: readonly SoundRow[];
}
export type SoundText = Exclude<keyof SoundRow, 'key' | 'given'>;

const NUMBERS = ['program', 'bankMsb', 'bankLsb'] as const,
  TEXTS = ['name', ...NUMBERS] as const satisfies readonly SoundText[];
const { fewestSounds, mostSounds, usualLoadingSeconds } = SOUND_PLAN_LIMITS;

/** Whole numbers only. Anything else is no number, which `soundPlanProblems` refuses. */
const whole = (text: string) => (/^\d{1,6}$/.test(text.trim()) ? Number(text) : NaN),
  seconds = (text: string) =>
    /^\d{1,6}([.,]\d{1,6})?$/.test(text.trim()) ? Number(text.replace(',', '.')) : NaN,
  bank = (text: string) => (text.trim() ? whole(text) : undefined);

export const soundRow = (texts: Partial<Omit<SoundRow, 'key'>> = {}): SoundRow => ({
  key: crypto.randomUUID(),
  name: '',
  program: '',
  bankMsb: '',
  bankLsb: '',
  ...texts,
});
/** A row for one more sound. Its program is the one after the last, when there is such a one. */
export function nextRow(rows: readonly SoundRow[]): SoundRow {
  const last = rows.at(-1),
    program = last ? whole(last.program) + 1 : 1,
    given = {
      program: program >= 1 && program <= 128 ? String(program) : '',
      bankMsb: last?.bankMsb ?? '',
      bankLsb: last?.bankLsb ?? '',
    };
  return soundRow({ ...given, given });
}
/** A run needs at least this many, so there are always that many places. */
export function withFewestRows(rows: readonly SoundRow[]): SoundRow[] {
  const all = [...rows];
  while (all.length < fewestSounds) all.push(nextRow(all));
  return all;
}
export const newSoundList = (): SoundList => ({
  changeBy: 'program',
  loading: String(usualLoadingSeconds),
  banks: false,
  rows: withFewestRows([]),
});

export function planOf({ changeBy, loading, banks, rows }: SoundList): SoundPlan {
  if (changeBy === 'hand') return { changeBy, sounds: rows.map(({ name }) => ({ name })) };
  return {
    changeBy,
    loadingSeconds: seconds(loading),
    sounds: rows.map(({ name, program, bankMsb, bankLsb }) => {
      const msb = banks ? bank(bankMsb) : undefined,
        lsb = banks ? bank(bankLsb) : undefined;
      return {
        name,
        program: whole(program),
        ...(msb !== undefined && { bankMsb: msb }),
        ...(lsb !== undefined && { bankLsb: lsb }),
      };
    }),
  };
}
/** Nothing was typed here yet, so nothing is wrong yet either. It is asked for at the start. */
export const isBlank = ({ rows }: SoundList, { sound, field }: SoundPlanProblem) =>
  sound !== undefined && field === 'name' && !rows[sound]?.name.trim();

/** Has a name, or a number that was not there before. An emptied field is nothing to keep. */
const isUsed = (row: SoundRow, before: SoundRow['given']) =>
  !!row.name.trim() ||
  (!!before && NUMBERS.some((number) => row[number].trim() && row[number] !== before[number]));
/**
 * Brings back the sounds of a run that were not saved. Those that were saved go, unless they were
 * changed since then. Whatever else is in the list by now stays, so it can become longer than a list
 * may be. `tooMany` counts what is over, and such a list must not be used.
 */
export function withUnsaved(
  list: SoundList,
  ran: readonly SoundRow[],
  wasSaved: (index: number) => boolean,
): SoundList {
  const now = new Map(list.rows.map((row) => [row.key, row])),
    asRun = new Map(ran.map((row) => [row.key, row])),
    unsaved = ran.filter((_, index) => !wasSaved(index)).map((row) => now.get(row.key) ?? row),
    others = list.rows.filter((row) => {
      const before = asRun.get(row.key);
      return (
        isUsed(row, before ?? row.given) &&
        (!before || TEXTS.some((text) => before[text] !== row[text]))
      );
    });
  return {
    ...list,
    rows: withFewestRows([
      ...unsaved,
      ...others.filter(({ key }) => !unsaved.some((row) => row.key === key)),
    ]),
  };
}

export const tooMany = ({ rows }: SoundList) => Math.max(0, rows.length - mostSounds);

/** What a field of the list takes. More would not come back in a new visit. */
export const LONGEST_TEXT = 200;
const STORAGE_KEY = 'op-patchstudio:sound-list:v1';
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= LONGEST_TEXT;

export function storeSoundList(list: SoundList) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* the list is still there until the page is closed */
  }
}
export function loadSoundList(): SoundList {
  const usual = newSoundList();
  try {
    const stored = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? 'null',
    ) as Partial<SoundList> | null;
    if (!stored || !Array.isArray(stored.rows)) return usual;
    const rows = (stored.rows as Array<Partial<Record<SoundText, unknown>> | null>)
      .slice(0, mostSounds)
      .map((row) =>
        soundRow(
          Object.fromEntries(
            TEXTS.flatMap((text) => (isText(row?.[text]) ? [[text, row[text]]] : [])),
          ),
        ),
      );
    return {
      changeBy: stored.changeBy === 'hand' ? 'hand' : 'program',
      loading: isText(stored.loading) ? stored.loading : usual.loading,
      banks: stored.banks === true,
      rows: withFewestRows(rows),
    };
  } catch {
    return usual;
  }
}
