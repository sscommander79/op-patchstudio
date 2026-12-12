import type { AppState } from '../context/AppContext';
import { isMappedDrumSample } from './deviceExportPreflight';
import { exportableMultisampleZones } from './multisampleZones';

/** Shared membership and argument mapping for measurement and the real download hook. */
export function prepareDeviceExport(
  state: AppState,
  instrument: 'drum' | 'multisample',
  includeUnassigned = false,
) {
  const settings = instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
  const exportState =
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
  const samples =
    instrument === 'drum'
      ? exportState.drumSamples.filter(
          (sample) => sample?.isLoaded && sample.file && sample.audioBuffer,
        )
      : exportableMultisampleZones(state.multisampleFiles)
          .map(({ zone }) => zone)
          .filter((sample) => sample.file && sample.audioBuffer);
  return {
    state: exportState,
    samples,
    sampleRate: settings.sampleRate || undefined,
    bitDepth: settings.bitDepth || undefined,
    channels: settings.channels === 1 ? 'mono' : 'keep',
    audioFormat: settings.audioFormat,
  } as const;
}
