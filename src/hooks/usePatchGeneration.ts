import { useCallback } from 'react';
import { useAppContext } from '../context/AppContext';
import {
  generateDrumPatch,
  generateMultisamplePatch,
  downloadBlob,
} from '../utils/patchGeneration';
import { prepareDeviceExport } from '../utils/deviceExportRequest';

export function usePatchGeneration() {
  const { state, dispatch } = useAppContext();

  const generateDrumPatchFile = useCallback(
    async (patchName?: string, options: { includeUnassigned?: boolean } = {}) => {
      try {
        dispatch({ type: 'SET_LOADING', payload: true });
        dispatch({ type: 'SET_ERROR', payload: null });

        const loadedSamples = state.drumSamples.filter((sample) => sample.isLoaded);
        if (loadedSamples.length === 0) {
          throw new Error('No samples loaded');
        }

        const finalPatchName =
          patchName || state.drumSettings.presetName || `drum_patch_${Date.now()}`;

        const request = prepareDeviceExport(state, 'drum', options.includeUnassigned !== false);
        const patchBlob = await generateDrumPatch(
          request.state,
          finalPatchName,
          request.sampleRate,
          request.bitDepth,
          request.channels,
          request.audioFormat,
        );

        const filename = `${finalPatchName}.preset.zip`;
        downloadBlob(patchBlob, filename);
        return { ok: true as const, filename };

        // Show success message (could be enhanced with a proper notification system)
      } catch (error) {
        console.error('Error generating drum patch:', error);
        const message = error instanceof Error ? error.message : 'Failed to generate patch';
        dispatch({
          type: 'SET_ERROR',
          payload: message,
        });
        return { ok: false as const, error: message };
      } finally {
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    },
    [state, dispatch],
  );

  const generateMultisamplePatchFile = useCallback(
    async (patchName?: string) => {
      try {
        dispatch({ type: 'SET_LOADING', payload: true });
        dispatch({ type: 'SET_ERROR', payload: null });

        if (state.multisampleFiles.length === 0) {
          throw new Error('No samples loaded');
        }

        const finalPatchName =
          patchName || state.multisampleSettings.presetName || `multisample_patch_${Date.now()}`;

        const request = prepareDeviceExport(state, 'multisample');
        const patchBlob = await generateMultisamplePatch(
          request.state,
          finalPatchName,
          request.sampleRate,
          request.bitDepth,
          request.channels,
          state.multisampleSettings.gain || 0,
          request.audioFormat,
        );

        const filename = `${finalPatchName}.preset.zip`;
        downloadBlob(patchBlob, filename);
        return { ok: true as const, filename };

        // Show success message
      } catch (error) {
        console.error('Error generating multisample patch:', error);
        const message = error instanceof Error ? error.message : 'Failed to generate patch';
        dispatch({
          type: 'SET_ERROR',
          payload: message,
        });
        return { ok: false as const, error: message };
      } finally {
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    },
    [state, dispatch],
  );

  return {
    generateDrumPatchFile,
    generateMultisamplePatchFile,
  };
}
