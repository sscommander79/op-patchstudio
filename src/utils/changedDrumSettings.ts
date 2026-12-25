import type { AppState, DrumSample } from '../context/AppContext';
import { defaultDrumSettings } from './defaultSettings';

const count = (changes: boolean[]) => changes.filter(Boolean).length;

/** How many settings of one sound are not standard. Its start and end are left out: the waveform shows them. */
export const changedSoundSettings = (sound: DrumSample | undefined) =>
  sound?.isLoaded
    ? count([
        sound.playmode !== 'oneshot',
        sound.reverse,
        sound.transpose !== 0,
        sound.gain !== 0,
        sound.pan !== 0,
      ])
    : 0;

/** The same for the settings of the whole kit. */
export function changedKitSettings(settings: AppState['drumSettings']) {
  const standard = defaultDrumSettings;
  // Zero means "as in the original", which is also what a reset sets.
  const formats = ['sampleRate', 'bitDepth', 'channels'] as const;
  const presets = ['playmode', 'transpose', 'velocity', 'volume', 'width'] as const;
  return count([
    ...formats.map((key) => settings[key] !== 0 && settings[key] !== standard[key]),
    ...presets.map((key) => settings.presetSettings[key] !== standard.presetSettings[key]),
    settings.normalize,
    // The level does something only while normalising is on.
    settings.normalize && settings.normalizeLevel !== standard.normalizeLevel,
    settings.autoZeroCrossing,
  ]);
}
