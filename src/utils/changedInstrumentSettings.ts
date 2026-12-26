import type { AppState } from '../context/AppContext';
import { defaultMultisampleSettings as standard } from './defaultSettings';
import { filesDecideLoop, loopFromFiles } from './fileLoops';

type Settings = AppState['multisampleSettings'];
const count = (changes: boolean[]) => changes.filter(Boolean).length;

/** Whether the loop switch was set to something else than the recordings give. */
export const changedLoop = (settings: Settings, files: AppState['multisampleFiles']) =>
  !filesDecideLoop(settings) && settings.loopEnabled !== loopFromFiles(files);

/** How many preset settings are not standard, without the loop switch. */
export function changedPresetSettings(settings: Settings) {
  const single = [
    'playmode',
    'loopOnRelease',
    'transpose',
    'velocitySensitivity',
    'volume',
    'width',
    'highpass',
    'portamentoType',
    'portamentoAmount',
    'tuningRoot',
  ] as const;
  const stages = ['attack', 'decay', 'sustain', 'release'] as const;
  return count([
    ...single.map((key) => settings[key] !== standard[key]),
    ...(['ampEnvelope', 'filterEnvelope'] as const).map((envelope) =>
      stages.some((stage) => settings[envelope][stage] !== standard[envelope][stage]),
    ),
  ]);
}

/** The same for the audio settings. */
export function changedInstrumentAudioSettings(settings: Settings) {
  return count([
    // Zero means "as in the original", which is also what a reset sets.
    ...(['sampleRate', 'bitDepth', 'channels'] as const).map(
      (key) => settings[key] !== 0 && settings[key] !== standard[key],
    ),
    settings.normalize,
    // The level does something only while normalising is on.
    settings.normalize && settings.normalizeLevel !== standard.normalizeLevel,
    settings.autoZeroCrossing,
    settings.cutAtLoopEnd,
    settings.gain !== 0,
  ]);
}
