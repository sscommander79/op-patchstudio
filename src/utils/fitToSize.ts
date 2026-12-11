import JSZip from 'jszip';
import type { AppAction, AppState } from '../context/AppContext';
import { AUDIO_CONSTANTS } from './constants';
import { generateDrumPatch, generateMultisamplePatch } from './patchGeneration';
import { isMappedDrumSample } from './deviceExportPreflight';
import { exportBitDepth } from './exportPlanning';
import { exportableMultisampleZones } from './multisampleZones';

export type Instrument = 'drum' | 'multisample';
export interface FitSettings {
  sampleRate: number;
  channels: number;
  bitDepth: number;
}
interface FitSource {
  state: AppState;
  instrument: Instrument;
  includeUnassigned: boolean;
}
interface FitBase {
  bytes: number;
  budget: number;
  source: FitSource;
}
export type FitResult =
  | (FitBase & { status: 'fits'; plan: FitSettings })
  | (FitBase & { status: 'cannot-fit'; shortfall: number });
const settingsFor = (state: AppState, instrument: Instrument) =>
  instrument === 'drum' ? state.drumSettings : state.multisampleSettings;

export function fitCandidates(state: AppState, instrument: Instrument): FitSettings[] {
  const settings = settingsFor(state, instrument);
  let candidate: FitSettings = {
    sampleRate: settings.sampleRate,
    channels: settings.channels,
    bitDepth: settings.bitDepth,
  };
  const candidates: FitSettings[] = [];
  const add = () => {
    if (
      candidate.sampleRate > 0 &&
      !candidates.some(
        (previous) =>
          previous.sampleRate === candidate.sampleRate &&
          previous.channels === candidate.channels &&
          previous.bitDepth === candidate.bitDepth,
      )
    )
      candidates.push({ ...candidate });
  };
  // Original is not a fit candidate, including for accepted resampled imports.
  add();
  for (const sampleRate of [44100, 22050, 11025]) {
    if (settings.sampleRate && sampleRate > settings.sampleRate) continue;
    candidate = { ...candidate, sampleRate };
    add();
  }
  candidate = { ...candidate, channels: 1 };
  add();
  const samples =
    instrument === 'drum'
      ? state.drumSamples.filter((sample) => sample?.isLoaded)
      : exportableMultisampleZones(state.multisampleFiles).map(({ zone }) => zone);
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
): Promise<number> {
  const settings = settingsFor(state, instrument);
  const exportedState =
    instrument === 'drum' && !includeUnassigned
      ? {
          ...state,
          drumSamples: state.drumSamples.map((sample, index) =>
            sample?.isLoaded && isMappedDrumSample(sample, index)
              ? sample
              : { ...sample, isLoaded: false },
          ),
        }
      : state;
  const rate = settings.sampleRate || undefined,
    depth = settings.bitDepth || undefined,
    channels = settings.channels === 1 ? 'mono' : 'keep';
  const blob =
    instrument === 'drum'
      ? await generateDrumPatch(
          exportedState,
          settings.presetName,
          rate,
          depth,
          channels,
          settings.audioFormat,
        )
      : await generateMultisamplePatch(
          exportedState,
          settings.presetName,
          rate,
          depth,
          channels,
          state.multisampleSettings.gain,
          settings.audioFormat,
        );
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  let bytes = 0;
  for (const entry of Object.values(zip.files))
    if (!entry.dir && /\.(wav|aif|aiff)$/i.test(entry.name))
      bytes += (await entry.async('uint8array')).byteLength;
  return bytes;
}

export async function findFitPlan(
  state: AppState,
  instrument: Instrument,
  includeUnassigned = false,
  options: { budget?: number; signal?: AbortSignal } = {},
): Promise<FitResult> {
  const budget = options.budget ?? AUDIO_CONSTANTS.PATCH_SIZE_LIMIT;
  if (!Number.isSafeInteger(budget) || budget < 0) throw new Error('Invalid fit budget.');
  const source = { state, instrument, includeUnassigned };
  let bytes = 0;
  const key = instrument === 'drum' ? 'drumSettings' : 'multisampleSettings';
  for (const plan of fitCandidates(state, instrument)) {
    options.signal?.throwIfAborted();
    // Yield between measurements so progress and cancellation stay responsive.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    options.signal?.throwIfAborted();
    const candidate = { ...state, [key]: { ...state[key], ...plan } };
    bytes = await measureExportAudioBytes(candidate, instrument, includeUnassigned);
    options.signal?.throwIfAborted();
    if (bytes <= budget) return { status: 'fits', plan, bytes, budget, source };
  }
  return { status: 'cannot-fit', bytes, shortfall: bytes - budget, budget, source };
}

export function fitSourceIsCurrent(state: AppState, result: FitResult): boolean {
  const { state: previous, instrument } = result.source;
  return (
    settingsFor(state, instrument) === settingsFor(previous, instrument) &&
    (instrument === 'drum'
      ? state.drumSamples === previous.drumSamples &&
        state.importedDrumPreset === previous.importedDrumPreset
      : state.multisampleFiles === previous.multisampleFiles &&
        state.importedMultisamplePreset === previous.importedMultisamplePreset) &&
    state.midiNoteMapping === previous.midiNoteMapping
  );
}

/** Synchronous source check immediately before dispatch; no intervening await. */
export function fitAction(state: AppState, result: FitResult): AppAction | null {
  if (result.status === 'cannot-fit') return null;
  if (!fitSourceIsCurrent(state, result))
    throw new Error('Samples or settings changed. Measure the fit again.');
  const { sampleRate, channels, bitDepth } = result.plan;
  const payload: AppAction[] =
    result.source.instrument === 'drum'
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
  return { type: 'BATCH_EDIT', payload };
}
