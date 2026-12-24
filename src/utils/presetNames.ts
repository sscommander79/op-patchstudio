/** Names of presets in the library, and of the folders that they become on the device. */
import { sanitizeName } from './audio';

/** Folder names are cut here, so a longer name could not be told from another one any more. */
export const PRESET_NAME_LENGTH = 64;

/** Stands in for names that cannot be a folder. */
const FALLBACK_NAME = 'Preset';

/** The folder that a name gives by itself. Nothing when none of it is left, or it is reserved. */
export function ownFolderStem(name: string): string | undefined {
  const stem = sanitizeName(name)
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, PRESET_NAME_LENGTH)
    .trim();
  return !stem || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? undefined : stem;
}
/** The folder that a preset is exported to, without its extension and without a number. */
export const presetFolderStem = (name: string) => ownFolderStem(name) ?? FALLBACK_NAME;

export const cleanPresetName = (name: string) => name.trim().replace(/\s+/g, ' ');

/** Names with one key would be one folder, or folders that nobody can tell apart. */
export const presetNameKey = (name: string) =>
  cleanPresetName(presetFolderStem(name)).toLowerCase();

/**
 * The wanted name, or that name with the first number that makes it free. A name that cannot be a
 * folder is given up for the one that its folder gets, so that a preset is called the same in the
 * library and on the device.
 *
 * Every numbered name keeps its number in its folder. So no two of them have one key, and the search
 * ends after at most one more than there are taken names.
 */
export function freePresetName(wanted: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map(presetNameKey)),
    clean = cleanPresetName(wanted),
    stem = ownFolderStem(clean),
    name = stem === undefined ? FALLBACK_NAME : clean;
  let candidate = name;
  for (let number = 2; used.has(presetNameKey(candidate)); number += 1) {
    const suffix = ` ${number}`,
      room = PRESET_NAME_LENGTH - suffix.length,
      // Cutting the name itself could leave only characters that a folder does not have.
      base = name.length <= room ? name : (stem ?? name).slice(0, room).trimEnd();
    candidate = base + suffix;
  }
  return candidate;
}
