import JSZip from 'jszip';
import type { AppAction, AppState } from '../context/AppContext';
import { AUDIO_CONSTANTS } from './constants';
import { prepareDeviceExport } from './deviceExportRequest';
import { exportBitDepth } from './exportPlanning';
import { generateDrumPatch, generateMultisamplePatch } from './patchGeneration';
import { isResampledSource } from './sampleRateStatus';

export type Instrument = 'drum' | 'multisample';
export interface FitSettings {
  sampleRate: number;
  channels: number;
  bitDepth: number;
}
interface FitSource {
  instrument: Instrument;
  includeUnassigned: boolean;
  settingsId: number;
  samplesId: number;
  importedPresetId: number;
  midiNoteMapping: AppState['midiNoteMapping'];
}
interface FitBase {
  bytes: number;
  budget: number;
  source: FitSource;
}
export type FitResult =
  | (FitBase & { status: 'fits' | 'already-fits'; plan: FitSettings })
  | (FitBase & { status: 'cannot-fit'; shortfall: number; measuredSettings: FitSettings });
const settingsFor = (state: AppState, instrument: Instrument) =>
  instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
// Tokens preserve immutable-asset freshness without retaining old project state or sample arrays.
const identities = new WeakMap<object, number>();
let nextIdentity = 1;
function identity(value: object | null | undefined): number {
  if (!value) return 0;
  let token = identities.get(value);
  if (token === undefined) {
    token = nextIdentity++;
    identities.set(value, token);
  }
  return token;
}
function captureSource(
  state: AppState,
  instrument: Instrument,
  includeUnassigned: boolean,
): FitSource {
  return {
    instrument,
    includeUnassigned,
    settingsId: identity(settingsFor(state, instrument)),
    samplesId: identity(instrument === 'drum' ? state.drumSamples : state.multisampleFiles),
    importedPresetId: identity(
      instrument === 'drum' ? state.importedDrumPreset : state.importedMultisamplePreset,
    ),
    midiNoteMapping: state.midiNoteMapping,
  };
}

export function fitCandidates(
  state: AppState,
  instrument: Instrument,
  includeUnassigned = false,
): FitSettings[] {
  const settings = settingsFor(state, instrument);
  const { samples } = prepareDeviceExport(state, instrument, includeUnassigned);
  const ceiling = Math.max(
    0,
    ...samples.map((sample) => {
      const decodedRate = sample.audioBuffer!.sampleRate;
      const originalRate = sample.originalSampleRate;
      return originalRate && Number.isFinite(originalRate) && originalRate > 0
        ? Math.min(originalRate, decodedRate)
        : decodedRate;
    }),
  );
  let candidate: FitSettings = {
    sampleRate: settings.sampleRate,
    channels: settings.channels,
    bitDepth: settings.bitDepth,
  };
  const candidates: FitSettings[] = [];
  // Always measure the current tuple first if N5 permits its rate policy.
  if (settings.sampleRate > 0 || !samples.some(isResampledSource))
    candidates.push({ ...candidate });
  const add = () => {
    if (
      !candidates.some(
        (previous) =>
          previous.sampleRate === candidate.sampleRate &&
          previous.channels === candidate.channels &&
          previous.bitDepth === candidate.bitDepth,
      )
    )
      candidates.push({ ...candidate });
  };
  for (const sampleRate of [44100, 22050, 11025]) {
    if (sampleRate > ceiling || (settings.sampleRate > 0 && sampleRate > settings.sampleRate))
      continue;
    candidate = { ...candidate, sampleRate };
    add();
  }
  // If no explicit reduction is legal, keep the permitted current rate while trying
  // mono and depth. This does not newly select Original or an above-ceiling rate.
  // With no permitted current or explicit rate (N5), there is nothing to measure.
  if (!candidates.length) return candidates;
  candidate = { ...candidate, channels: 1 };
  add();
  const depth =
    settings.bitDepth ||
    Math.max(8, ...samples.map((sample) => exportBitDepth(sample, 0, settings.audioFormat)));
  for (const bitDepth of [24, 16, 8]) {
    if (bitDepth >= depth) continue;
    candidate = { ...candidate, bitDepth };
    add();
  }
  return candidates;
}

/** Measure complete encoded audio entries from the real generator, never ZIP or decoded sizes. */
export async function measureExportAudioBytes(
  state: AppState,
  instrument: Instrument,
  includeUnassigned = false,
  signal?: AbortSignal,
): Promise<number> {
  const settings = settingsFor(state, instrument);
  const request = prepareDeviceExport(state, instrument, includeUnassigned);
  const blob =
    instrument === 'drum'
      ? await generateDrumPatch(
          request.state,
          settings.presetName,
          request.sampleRate,
          request.bitDepth,
          request.channels,
          request.audioFormat,
          signal,
        )
      : await generateMultisamplePatch(
          request.state,
          settings.presetName,
          request.sampleRate,
          request.bitDepth,
          request.channels,
          state.multisampleSettings.gain || 0,
          request.audioFormat,
          signal,
        );
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  signal?.throwIfAborted();
  let bytes = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !/\.(wav|aif|aiff)$/i.test(entry.name)) continue;
    bytes += (await entry.async('uint8array')).byteLength;
    signal?.throwIfAborted();
  }
  return bytes;
}

export async function findFitPlan(
  state: AppState,
  instrument: Instrument,
  includeUnassigned = false,
  options: { budget?: number; signal?: AbortSignal; measure?: typeof measureExportAudioBytes } = {},
): Promise<FitResult> {
  const budget = options.budget ?? AUDIO_CONSTANTS.PATCH_SIZE_LIMIT;
  if (!Number.isSafeInteger(budget) || budget < 0) throw new Error('Invalid fit budget.');
  const source = captureSource(state, instrument, includeUnassigned);
  const current = settingsFor(state, instrument);
  let bytes = 0;
  const key = instrument === 'drum' ? 'drumSettings' : 'multisampleSettings';
  const candidates = fitCandidates(state, instrument, includeUnassigned);
  if (!candidates.length)
    throw new Error(
      'No permitted export rate fits the source-rate ceiling. Choose a supported explicit rate before fitting.',
    );
  for (const plan of candidates) {
    options.signal?.throwIfAborted();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    options.signal?.throwIfAborted();
    const candidate = { ...state, [key]: { ...state[key], ...plan } };
    bytes = await (options.measure ?? measureExportAudioBytes)(
      candidate,
      instrument,
      includeUnassigned,
      options.signal,
    );
    options.signal?.throwIfAborted();
    if (bytes <= budget) {
      const unchanged =
        plan.sampleRate === current.sampleRate &&
        plan.channels === current.channels &&
        plan.bitDepth === current.bitDepth;
      return { status: unchanged ? 'already-fits' : 'fits', plan, bytes, budget, source };
    }
  }
  return {
    status: 'cannot-fit',
    bytes,
    shortfall: bytes - budget,
    measuredSettings: candidates[candidates.length - 1],
    budget,
    source,
  };
}

export function fitSourceIsCurrent(state: AppState, result: FitResult): boolean {
  const now = captureSource(state, result.source.instrument, result.source.includeUnassigned);
  return (
    now.settingsId === result.source.settingsId &&
    now.samplesId === result.source.samplesId &&
    now.importedPresetId === result.source.importedPresetId &&
    now.midiNoteMapping === result.source.midiNoteMapping
  );
}

export type FitCommit = Extract<AppAction, { type: 'COMMIT_GUARDED_EDIT' }>;

/**
 * The plan as one guarded edit. The check here ties the measurement to the state the caller has;
 * the reducer then checks that this state is still the project, which an edit can change unseen.
 */
export function fitAction(state: AppState, result: FitResult): FitCommit | null {
  if (result.status === 'cannot-fit') return null;
  if (!fitSourceIsCurrent(state, result))
    throw new Error('Samples or settings changed. Measure the fit again.');
  if (result.status === 'already-fits') return null;
  const { sampleRate, channels, bitDepth } = result.plan;
  const drum = result.source.instrument === 'drum';
  const edits: AppAction[] = drum
    ? [
        { type: 'SET_DRUM_SAMPLE_RATE', payload: sampleRate },
        { type: 'SET_DRUM_CHANNELS', payload: channels },
        { type: 'SET_DRUM_BIT_DEPTH', payload: bitDepth },
      ]
    : [
        { type: 'SET_MULTISAMPLE_SAMPLE_RATE', payload: sampleRate },
        { type: 'SET_MULTISAMPLE_CHANNELS', payload: channels },
        { type: 'SET_MULTISAMPLE_BIT_DEPTH', payload: bitDepth },
      ];
  const { midiNoteMapping } = state;
  return {
    type: 'COMMIT_GUARDED_EDIT',
    payload: {
      operationId: crypto.randomUUID(),
      expected: drum
        ? {
            midiNoteMapping,
            drumSettings: state.drumSettings,
            drumSamples: state.drumSamples,
            importedDrumPreset: state.importedDrumPreset,
          }
        : {
            midiNoteMapping,
            multisampleSettings: state.multisampleSettings,
            multisampleFiles: state.multisampleFiles,
            importedMultisamplePreset: state.importedMultisamplePreset,
          },
      edits,
    },
  };
}
