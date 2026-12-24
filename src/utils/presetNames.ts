/** Names of presets in the library, and of the folders that they become on the device. */
import { sanitizeName } from './audio';

/** Folder names are cut here, so a longer name could not be told from another one any more. */
export const PRESET_NAME_LENGTH = 64;

/** The folder that a preset is exported to, without its extension and without a number. */
export function presetFolderStem(name: string): string {
  const stem = sanitizeName(name)
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, PRESET_NAME_LENGTH)
    .trim();
  return !stem || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? 'Preset' : stem;
}

export const cleanPresetName = (name: string) => name.trim().replace(/\s+/g, ' ');

/** Names with one key would be one folder, or folders that nobody can tell apart. */
export const presetNameKey = (name: string) =>
  cleanPresetName(presetFolderStem(name)).toLowerCase();

/** The wanted name, or that name with the first number that makes it free. */
export function freePresetName(wanted: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map(presetNameKey)),
    name = cleanPresetName(wanted);
  let candidate = name;
  for (let number = 2; used.has(presetNameKey(candidate)); number += 1) {
    const suffix = ` ${number}`;
    candidate = name.slice(0, PRESET_NAME_LENGTH - suffix.length).trimEnd() + suffix;
  }
  return candidate;
}
