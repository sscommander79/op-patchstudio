// JSON import utilities for OP-XY preset files
import { deepMerge, internalToPercent } from './valueConversions';
import type { AppState } from '../context/AppContext';

// Types for imported JSON structures
interface ImportedEngineSettings {
  playmode?: string;
  transpose?: number;
  'velocity.sensitivity'?: number;
  volume?: number;
  width?: number;
  highpass?: number;
  'portamento.amount'?: number;
  'portamento.type'?: number;
  'tuning.root'?: number;
  [key: string]: unknown;
}

interface ImportedEnvelopeSettings {
  amp?: Partial<AppState['multisampleSettings']['ampEnvelope']>;
  filter?: Partial<AppState['multisampleSettings']['filterEnvelope']>;
  [key: string]: unknown;
}

export interface ImportedPresetJson {
  engine?: ImportedEngineSettings;
  envelope?: ImportedEnvelopeSettings;
  fx?: unknown;
  lfo?: unknown;
  octave?: number;
  name?: string;
  type?: string;
  [key: string]: unknown;
}

const playmodes: ReadonlySet<AppState['multisampleSettings']['playmode']> = new Set([
  'poly',
  'mono',
  'legato',
]);

function isPlaymode(value: unknown): value is AppState['multisampleSettings']['playmode'] {
  return (
    typeof value === 'string' && playmodes.has(value as AppState['multisampleSettings']['playmode'])
  );
}

function mergeEnvelope(
  current: AppState['multisampleSettings']['ampEnvelope'],
  imported: Partial<AppState['multisampleSettings']['ampEnvelope']> | undefined,
): AppState['multisampleSettings']['ampEnvelope'] {
  const merged = { ...current };
  if (!imported) return merged;

  (['attack', 'decay', 'sustain', 'release'] as const).forEach((key) => {
    if (typeof imported[key] === 'number') merged[key] = imported[key];
  });
  return merged;
}

export function hydrateMultisampleSettings(
  current: AppState['multisampleSettings'],
  imported: ImportedPresetJson,
): AppState['multisampleSettings'] {
  const settings: AppState['multisampleSettings'] = {
    ...current,
    ampEnvelope: mergeEnvelope(current.ampEnvelope, imported.envelope?.amp),
    filterEnvelope: mergeEnvelope(current.filterEnvelope, imported.envelope?.filter),
  };
  const engine = imported.engine;

  const loops = (Array.isArray(imported.regions) ? imported.regions : []).map(
    (region: Record<string, unknown> | null) => region?.['loop.enabled'],
  );
  // One switch counts for the whole instrument here, so it is on only when every sound says that it loops.
  if (loops.some((loop) => typeof loop === 'boolean')) {
    settings.loopEnabled = loops.every((loop) => loop === true);
    settings.loopSetBy = 'chosen';
  }

  if (typeof imported.name === 'string' && imported.name) settings.presetName = imported.name;
  if (!engine) return settings;

  if (isPlaymode(engine.playmode)) settings.playmode = engine.playmode;
  if (typeof engine.transpose === 'number') settings.transpose = engine.transpose;
  if (typeof engine['velocity.sensitivity'] === 'number') {
    settings.velocitySensitivity = internalToPercent(engine['velocity.sensitivity']);
  }
  if (typeof engine.volume === 'number') settings.volume = internalToPercent(engine.volume);
  if (typeof engine.width === 'number') settings.width = internalToPercent(engine.width);
  if (typeof engine.highpass === 'number') settings.highpass = internalToPercent(engine.highpass);
  if (typeof engine['portamento.amount'] === 'number') {
    settings.portamentoAmount = internalToPercent(engine['portamento.amount']);
  }
  if (typeof engine['portamento.type'] === 'number') {
    settings.portamentoType = engine['portamento.type'] === 0 ? 'linear' : 'exponential';
  }
  if (typeof engine['tuning.root'] === 'number') settings.tuningRoot = engine['tuning.root'];

  return settings;
}

// Merge imported preset settings with base JSON during patch generation
export function mergeImportedSettings(
  baseJson: object,
  importedJson?: ImportedPresetJson | null,
): void {
  if (!importedJson) return;
  const mutableBase = baseJson as Record<string, unknown>;

  // Merge sections that should be preserved from imported preset
  const sectionsToMerge = ['engine', 'envelope', 'fx', 'lfo'] as const;

  sectionsToMerge.forEach((section) => {
    if (importedJson[section]) {
      if (!mutableBase[section]) mutableBase[section] = {};
      deepMerge(
        mutableBase[section] as Record<string, unknown>,
        importedJson[section] as Record<string, unknown>,
      );
    }
  });

  if (typeof importedJson.octave === 'number') mutableBase.octave = importedJson.octave;
}
