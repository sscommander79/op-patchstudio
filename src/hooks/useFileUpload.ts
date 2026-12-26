import { useResampleConsent } from './useResampleConsent';
import { nativeRateFailure } from '../utils/nativeAudioDecoder';
import { useEffect, useRef } from 'react';
import { useMultisampleRootChoice } from '../components/multisample/useMultisampleRootChoice';
import { useCallback } from 'react';
import { useAppContext, type DrumSample, type MultisampleFile } from '../context/AppContext';
import { readAudioMetadata } from '../utils/audioFormats';

export function useFileUpload() {
  const { state, dispatch } = useAppContext();
  const rootChoice = useMultisampleRootChoice();
  const { requestConsent, cancelConsent, consentDialog } = useResampleConsent();
  const generation = useRef(state.projectGeneration);
  generation.current = state.projectGeneration;
  useEffect(() => cancelConsent(), [cancelConsent, state.projectGeneration]);
  const readWithConsent = useCallback(
    async (file: File) => {
      const expected = generation.current;
      try {
        return await readAudioMetadata(file, state.midiNoteMapping);
      } catch (error) {
        const failure = nativeRateFailure(error);
        if (!failure) throw error;
        if (!(await requestConsent(failure.message)) || expected !== generation.current)
          return null;
        const metadata = await readAudioMetadata(file, state.midiNoteMapping, true);
        return expected === generation.current ? metadata : null;
      }
    },
    [requestConsent, state.midiNoteMapping],
  );

  const handleDrumSampleUpload = useCallback(
    async (file: File, index: number) => {
      try {
        dispatch({ type: 'SET_LOADING', payload: true });
        dispatch({ type: 'SET_ERROR', payload: null });

        // Enhanced audio processing with metadata extraction
        const metadata = await readWithConsent(file);
        if (!metadata) return;

        dispatch({
          type: 'LOAD_DRUM_SAMPLE',
          payload: {
            index,
            file,
            audioBuffer: metadata.audioBuffer,
            metadata,
          },
        });
      } catch (error) {
        console.error('Error loading drum sample:', error);
        dispatch({
          type: 'SET_ERROR',
          payload: error instanceof Error ? error.message : 'Failed to load audio file',
        });
      } finally {
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    },
    [dispatch, readWithConsent],
  );

  const handleMultisampleUpload = useCallback(
    async (file: File, rootNoteOverride?: number) => {
      try {
        dispatch({ type: 'SET_LOADING', payload: true });
        dispatch({ type: 'SET_ERROR', payload: null });

        await rootChoice.requestLoad(
          readWithConsent(file).then((metadata) =>
            metadata
              ? {
                  file,
                  audioBuffer: metadata.audioBuffer,
                  metadata,
                  rootNoteOverride,
                }
              : null,
          ),
        );
      } catch (error) {
        console.error('Error loading multisample file:', error);
        dispatch({
          type: 'SET_ERROR',
          payload: error instanceof Error ? error.message : 'Failed to load audio file',
        });
      } finally {
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    },
    [dispatch, readWithConsent, rootChoice],
  );

  const clearDrumSample = useCallback(
    (index: number, expected?: DrumSample, projectGeneration?: number) => {
      dispatch({ type: 'CLEAR_DRUM_SAMPLE', payload: index, expected, projectGeneration });
    },
    [dispatch],
  );

  const clearMultisampleFile = useCallback(
    (index: number, expected?: MultisampleFile, projectGeneration?: number) => {
      dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: index, expected, projectGeneration });
    },
    [dispatch],
  );

  return {
    resampleConsentDialog: consentDialog,
    handleDrumSampleUpload,
    handleMultisampleUpload,
    clearDrumSample,
    clearMultisampleFile,
  };
}
