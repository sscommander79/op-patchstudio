import type { AppState } from '../context/AppContext';
import { defaultMultisampleSettings as standard } from './defaultSettings';
import { filesDecideLoop } from './fileLoops';

type Settings = AppState['multisampleSettings'];
const count = (changes: boolean[]) => changes.filter(Boolean).length;

/** Whether the loop switch was set by somebody to something else than a new instrument has. */
const changedLoop = (settings: Settings) =>
  !filesDecideLoop(settings) && settings.loopEnabled !== standard.loopEnabled;

/** How many preset settings are not standard. The loop switch counts only where it is shown among them. */
export function changedPresetSettings(settings: Settings, loopSwitch = true) {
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
    loopSwitch && changedLoop(settings),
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
