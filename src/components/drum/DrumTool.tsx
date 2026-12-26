import { ProcessingButton } from '../common/ProcessingDialog';
import { useCallback, useContext, useState, useEffect, useRef } from 'react';
import { DrumFunctionButton, DrumMachine } from './DrumDesignPrimitives';
import { AdvancedSection } from '../common/AdvancedSection';
import { useInTopDialog } from '../../hooks/useOwnedDialog';
import { changedKitSettings, changedSoundSettings } from '../../utils/changedDrumSettings';
import './DrumDesign.css';
import { flushSync } from 'react-dom';
import { useAppContext, type AppAction } from '../../context/AppContext';
import { ConfirmationModal } from '../common/ConfirmationModal';
import {
  RecordingModal,
  type RecordingStart,
  type RecordingTarget,
} from '../common/RecordingModal';
import { AudioProcessingSection } from '../common/AudioProcessingSection';

import { DrumSampleTable } from './DrumSampleTable';
import { DrumPresetSettings } from './DrumPresetSettings';
import { DrumBulkEditModal } from './DrumBulkEditModal';
import { useFileUpload } from '../../hooks/useFileUpload';
import { useOpenedProject } from '../../hooks/useOpenedProject';
import { audioBufferToWav } from '../../utils/wavExport';
import { AUDIO_FILE_ACCEPT, readAudioMetadata } from '../../utils/audioFormats';
import { nativeRateFailure } from '../../utils/nativeAudioDecoder';
import { DrumKeyboardContainer } from './DrumKeyboardContainer';
import { sessionStorageIndexedDB } from '../../utils/sessionStorageIndexedDB';
import { questionText } from '../../utils/removalQuestion';
import { wasRefused } from '../../utils/windowClosedNotice';
import { parseOP1DrumPreset, isOP1DrumPreset } from '../../utils/op1DrumPresetParser';
import { leftDuringOP1Import } from '../../utils/op1ImportNotice';
import { AUDIO_CONSTANTS } from '../../utils/constants';
import { drumInstrumentResetActions } from '../../utils/instrumentReset';
import { SliceAudioModal, type SliceSourceRequest } from './SliceAudioModal';
import type { PreparedSliceApplication } from '../../utils/audioSlicing';
import { LookAtFiles } from '../common/LookAtFiles';
import { LookAtFilesContext } from '../common/LookAtFilesContext';
import { useAudioImport } from '../common/AudioImportContext';
import { DrumFocusWorkspace } from './DrumFocusWorkspace';
import { DrumSoundSettings } from './DrumSoundSettings';
import { DrumMove, WaitingSounds } from './DrumPlaces';
import { DRUM_PADS } from '../../utils/drumLayout';
import { placeOf, sameSound } from '../../utils/drumPlaces';
import { KeyboardRowLoader } from './KeyboardRowLoader';
import { StudioDemoLoader } from './StudioDemoLoader';
import type { Notification } from '../common/NotificationSystem';
import type { RecorderRequest } from '../common/MainTabs';

export function DrumTool({
  recorderRequest,
  onRecorderRequestConsumed,
}: {
  recorderRequest?: RecorderRequest | null;
  onRecorderRequestConsumed?: () => void;
} = {}) {
  const { state, dispatch } = useAppContext();
  /** What was asked for. Otherwise an empty kit shows its sources, and a filled one itself. */
  const [view, setView] = useState<'sources' | 'kit' | null>(null);
  useEffect(() => {
    document.body.classList.add('drum-design-active');
    return () => document.body.classList.remove('drum-design-active');
  }, []);
  const { handleDrumSampleUpload, clearDrumSample, resampleConsentDialog } = useFileUpload();
  const audioImport = useAudioImport();
  const consumedRecorderRequest = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    message: string;
    removes?: AppAction;
    onConfirm: () => void | Promise<void>;
  }>({ isOpen: false, message: '', onConfirm: async () => {} });
  const closeQuestion = () =>
    setConfirmDialog({ isOpen: false, message: '', onConfirm: async () => {} });
  /** The project that the question is about. Its yes counts for no other one. */
  const askedIn = useOpenedProject(confirmDialog.isOpen, closeQuestion);
  const [recordingModal, setRecordingModal] = useState<{
    isOpen: boolean;
    target: RecordingTarget;
    start: RecordingStart;
  }>({ isOpen: false, target: { kind: 'drum' }, start: 'one' });
  const [bulkEditModal, setBulkEditModal] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<'focus' | 'table'>('focus');
  /** The pad or waiting sound in view. Only a pad that a person chose is meant for the next file. */
  const [selection, setSelection] = useState({ index: 0, byPerson: false });
  const selectedSampleIndex = selection.index;
  const chosenPad =
    selection.byPerson && selectedSampleIndex < DRUM_PADS ? selectedSampleIndex : null;
  const [sliceRequest, setSliceRequest] = useState<SliceSourceRequest | null>(null);
  const sliceSourceInputRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const op1InputRef = useRef<HTMLInputElement>(null);
  const currentStateRef = useRef(state);
  const op1ImportRef = useRef<{ filename: string; controller: AbortController } | null>(null);
  currentStateRef.current = state;

  const selectSample = (index: number) => setSelection({ index, byPerson: true });
  const hasLoadedSamples = state.drumSamples.some((sample) => sample?.isLoaded);
  // Another project closes the windows of the kit, and they say so. The kit stays until they have.
  const [knownProject, setKnownProject] = useState(state.projectGeneration);
  const kitWasShown = useRef(false);
  const closesWindows = knownProject !== state.projectGeneration && kitWasShown.current;
  const showSources = !closesWindows && (view ? view === 'sources' : !hasLoadedSamples);
  useEffect(() => {
    kitWasShown.current = !showSources;
  }, [showSources]);
  // Sounds that arrive are shown in the kit, wherever they come from.
  useEffect(() => {
    if (hasLoadedSamples) setView(null);
  }, [state.drumSamples, hasLoadedSamples]);
  useEffect(() => {
    setView(null);
    setKnownProject(state.projectGeneration);
  }, [state.projectGeneration]);

  // When sounds come, go or change places and nobody chose anew, the view follows them. A pad that a
  // person chose is meant for the next file until then: as long as it is the one in view, with what was
  // on it, in the same project. An open window comes first; what arrives meanwhile is shown after it,
  // also when something else was refused later.
  const {
    drumSamples,
    projectGeneration = 0,
    importCommitResult,
    sliceCommitResult,
    recordingCommitResult,
  } = state;
  const seen = useRef({ selection, drumSamples, projectGeneration });
  const receipts = useRef<unknown[]>([]);
  const arrived = useRef(false);
  const headingInTop = useInTopDialog(headingRef);
  useEffect(() => {
    const results = [importCommitResult, sliceCommitResult, recordingCommitResult];
    if (results.some((it, i) => it?.status === 'committed' && it !== receipts.current[i]))
      arrived.current = true;
    receipts.current = results;
    if (!headingInTop) return;
    const before = seen.current,
      hasArrived = arrived.current;
    seen.current = { selection, drumSamples, projectGeneration };
    arrived.current = false;
    const { index } = selection,
      gone = index >= DRUM_PADS && !drumSamples[index]?.isLoaded;
    if (!gone && selection !== before.selection) return;
    const loaded = drumSamples.flatMap((sample, place) => (sample?.isLoaded ? [place] : [])),
      added = hasArrived
        ? loaded.find(
            (place) => !before.drumSamples.some((it) => sameSound(it, drumSamples[place])),
          )
        : undefined,
      moved = placeOf(drumSamples, before.drumSamples[index], index),
      next =
        added ??
        (moved >= 0
          ? moved
          : gone
            ? (loaded.find((place) => place > index) ??
              loaded.find((place) => place >= DRUM_PADS) ??
              loaded[0] ??
              0)
            : index);
    if (
      added === undefined &&
      next === index &&
      projectGeneration === before.projectGeneration &&
      sameSound(drumSamples[index], before.drumSamples[index])
    )
      return;
    setSelection((current) => (current === selection ? { index: next, byPerson: false } : current));
  }, [
    headingInTop,
    selection,
    drumSamples,
    projectGeneration,
    importCommitResult,
    sliceCommitResult,
    recordingCommitResult,
  ]);

  // The button that changed the screen went with it, so the heading of the new one takes the focus.
  const shownSources = useRef(showSources);
  useEffect(() => {
    if (shownSources.current === showSources || !headingInTop) return;
    shownSources.current = showSources;
    if (!document.activeElement || document.activeElement === document.body)
      headingRef.current?.focus();
  }, [showSources, headingInTop]);
  // So did the button that removed or moved a sound, or it can do no more. A dialog gives the focus back first.
  const soundHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusSound = useRef(false);
  useEffect(() => {
    if (!focusSound.current || !headingInTop) return;
    focusSound.current = false;
    (soundHeadingRef.current ?? headingRef.current)?.focus();
  });

  const handleSampleRateChange = (value: string) => {
    dispatch({ type: 'SET_DRUM_SAMPLE_RATE', payload: parseInt(value) });
  };

  const handleBitDepthChange = (value: string) => {
    dispatch({ type: 'SET_DRUM_BIT_DEPTH', payload: parseInt(value) });
  };

  const handleChannelsChange = (value: string) => {
    dispatch({ type: 'SET_DRUM_CHANNELS', payload: parseInt(value) });
  };

  const handleNormalizeChange = (enabled: boolean) => {
    dispatch({ type: 'SET_DRUM_NORMALIZE', payload: enabled });
  };

  const handleNormalizeLevelChange = (level: number) => {
    dispatch({ type: 'SET_DRUM_NORMALIZE_LEVEL', payload: level });
  };

  const handleResetAudioSettingsConfirm = () => {
    setConfirmDialog({
      isOpen: true,
      message: 'are you sure you want to reset all audio processing settings to defaults?',
      onConfirm: () => {
        dispatch({
          type: 'BATCH_EDIT',
          payload: [
            { type: 'SET_DRUM_SAMPLE_RATE', payload: 0 },
            { type: 'SET_DRUM_BIT_DEPTH', payload: 0 },
            { type: 'SET_DRUM_CHANNELS', payload: 0 },
            { type: 'SET_DRUM_NORMALIZE', payload: false },
            { type: 'SET_DRUM_NORMALIZE_LEVEL', payload: AUDIO_CONSTANTS.DRUM_NORMALIZATION_LEVEL },
          ],
          projectGeneration: askedIn,
        });
        closeQuestion();
      },
    });
  };

  const handleFileUpload = async (index: number, file: File) => {
    try {
      if (audioImport) {
        audioImport.beginFiles([file], { instrument: 'drum', drumPads: [index] });
        return;
      }
      // Validate file before processing
      if (!file || file.size === 0) {
        throw new Error('Invalid file: file is empty or null');
      }

      // Check file type
      const isValidAudioFile =
        file.type.startsWith('audio/') ||
        file.name.toLowerCase().endsWith('.wav') ||
        file.name.toLowerCase().endsWith('.aif') ||
        file.name.toLowerCase().endsWith('.aiff') ||
        file.name.toLowerCase().endsWith('.mp3') ||
        file.name.toLowerCase().endsWith('.m4a') ||
        file.name.toLowerCase().endsWith('.ogg') ||
        file.name.toLowerCase().endsWith('.flac');

      if (!isValidAudioFile) {
        throw new Error(
          `Unsupported file type: ${file.type}. Please upload a WAV, AIF, AIFF, MP3, M4A, OGG, or FLAC file.`,
        );
      }

      await handleDrumSampleUpload(file, index);
    } catch (error) {
      console.error('Error uploading file:', error);
      // You could add user notification here if needed
    }
  };

  const handleFocusedFileUpload = async (index: number, file: File) => {
    if (index < 24) {
      const target = state.drumSamples[index];
      if (audioImport && target?.isLoaded && target.file && target.audioBuffer) {
        audioImport.beginFiles([file], {
          instrument: 'drum',
          drumPadReplacement: {
            padIndex: index,
            expected: { file: target.file, audioBuffer: target.audioBuffer },
          },
        });
        return;
      }
      await handleFileUpload(index, file);
      return;
    }
    const target = state.drumSamples[index];
    if (audioImport && target?.file && target.audioBuffer) {
      audioImport.beginFiles([file], {
        instrument: 'drum',
        drumReplacement: { file: target.file, audioBuffer: target.audioBuffer },
      });
      return;
    }
    dispatch({
      type: 'ADD_NOTIFICATION',
      payload: {
        id: crypto.randomUUID(),
        type: 'error',
        title: 'replacement not applied',
        message: 'The selected tray sound is no longer available. Select it again.',
      },
    });
  };

  const handleFilesUpload = async (startIndex: number, files: File[]) => {
    const pads = files.map((_file, offset) => startIndex + offset).filter((index) => index < 24);
    if (audioImport) {
      audioImport.beginFiles(files, { instrument: 'drum', drumPads: pads });
      return;
    }
    for (const [offset, file] of files.entries()) await handleFileUpload(startIndex + offset, file);
  };

  // Ends an OP-1 import that is still being read. Its result is dropped when it comes.
  const stopOP1Import = useCallback(
    (notice: (filename: string) => Omit<Notification, 'id'>) => {
      const running = op1ImportRef.current;
      if (!running) return;
      op1ImportRef.current = null;
      running.controller.abort();
      dispatch({ type: 'SET_LOADING', payload: false });
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: `op1-import-stopped-${crypto.randomUUID()}`,
          ...notice(running.filename),
        },
      });
    },
    [dispatch],
  );
  useEffect(() => () => stopOP1Import(leftDuringOP1Import), [stopOP1Import]);

  const handleOP1PresetImport = async (file: File) => {
    stopOP1Import((filename) => ({
      type: 'info',
      title: 'OP-1 import stopped',
      message: `Another OP-1 import was started while “${filename}” was being read. Nothing was added from “${filename}”.`,
    }));
    const operation = { filename: file.name, controller: new AbortController() };
    const { signal } = operation.controller;
    op1ImportRef.current = operation;
    const { drumSamples, drumSettings, importedDrumPreset } = currentStateRef.current;
    try {
      dispatch({ type: 'SET_LOADING', payload: true });
      dispatch({ type: 'SET_ERROR', payload: null });

      // Read file as ArrayBuffer
      const arrayBuffer = await file.arrayBuffer();
      if (signal.aborted) return;

      // Check if this is an OP-1 drum preset
      if (!isOP1DrumPreset(arrayBuffer)) {
        throw new Error('This file does not appear to be a valid OP-1 drum preset');
      }

      // Parse the OP-1 drum preset
      const preset = await parseOP1DrumPreset(arrayBuffer, file.name);
      if (signal.aborted) return;

      // Convert samples to the format expected by the app context
      const samples = await Promise.all(
        preset.samples.map(async (sample) => {
          // Convert AudioBuffer to WAV blob for file creation
          const wavBlob = await audioBufferToWav(sample.audioBuffer, 16, { signal });
          const file = new File([wavBlob], `${sample.name}.wav`, { type: 'audio/wav' });

          return {
            keyIndex: sample.keyIndex,
            file,
            audioBuffer: sample.audioBuffer,
            metadata: sample.metadata,
            name: sample.name,
          };
        }),
      );

      if (signal.aborted) return;
      if (!samples.length)
        throw new Error(`No sound could be read from “${file.name}”. Nothing was changed.`);

      // The project decides whether this is still the kit of the import, and tells the result.
      dispatch({
        type: 'IMPORT_OP1_DRUM_PRESET',
        payload: {
          operationId: crypto.randomUUID(),
          filename: file.name,
          expected: { drumSamples, drumSettings, importedDrumPreset },
          samples,
          presetName: preset.name,
        },
      });
    } catch (error) {
      if (signal.aborted) return;
      console.error('Error importing OP-1 preset:', error);
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: Date.now().toString(),
          type: 'error',
          title: 'import failed',
          message: error instanceof Error ? error.message : 'failed to import OP-1 preset',
        },
      });
    } finally {
      if (operation === op1ImportRef.current) {
        op1ImportRef.current = null;
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    }
  };

  const handleClearSample = (index: number) => {
    const chosen = state.drumSamples[index];
    setConfirmDialog({
      isOpen: true,
      message: 'are you sure you want to clear this sample?',
      removes: { type: 'CLEAR_DRUM_SAMPLE', payload: index, expected: chosen },
      onConfirm: async () => {
        clearDrumSample(index, chosen, askedIn);
        // Its pad stays in view for the next sound, also when this was the last one.
        setView('kit');
        setSelection((current) => ({ ...current }));
        focusSound.current = true;
        closeQuestion();
      },
    });
  };

  const handleAddUnassignedSamples = async (files: File[], selectedPad: number | null = null) => {
    if (audioImport) {
      audioImport.beginFiles(
        files,
        files.length === 1 && selectedPad !== null
          ? { instrument: 'drum', drumPads: [selectedPad] }
          : { instrument: 'drum' },
      );
      return;
    }
    for (const file of files) {
      try {
        dispatch({ type: 'SET_LOADING', payload: true });
        dispatch({ type: 'SET_ERROR', payload: null });

        const metadata = await readAudioMetadata(file, state.midiNoteMapping);

        dispatch({
          type: 'ADD_UNASSIGNED_DRUM_SAMPLE',
          payload: {
            file,
            audioBuffer: metadata.audioBuffer,
            metadata,
          },
        });

        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: {
            id: Date.now().toString(),
            type: 'success',
            title: 'sample added',
            message: `"${file.name}" added without a pad`,
          },
        });
      } catch (error) {
        console.error('Error adding unassigned sample:', error);
        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: {
            id: Date.now().toString(),
            type: 'error',
            title: 'upload failed',
            message: nativeRateFailure(error)
              ? `Native-rate import at ${nativeRateFailure(error)!.sourceRate} Hz is unavailable. No sample was imported.`
              : error instanceof Error
                ? error.message
                : 'failed to add sample',
          },
        });
      } finally {
        dispatch({ type: 'SET_LOADING', payload: false });
      }
    }
  };

  const openExistingSlicer = (index: number) => {
    const sample = state.drumSamples[index];
    if (!sample?.isLoaded || !sample.audioBuffer || !sample.file) return;
    const extension = sample.file.name.toLowerCase().split('.').pop();
    const format =
      extension === 'aif'
        ? 'aif'
        : extension === 'aiff'
          ? 'aiff'
          : extension === 'mp3'
            ? 'mp3'
            : extension === 'm4a'
              ? 'm4a'
              : extension === 'ogg'
                ? 'ogg'
                : extension === 'flac'
                  ? 'flac'
                  : 'wav';
    setSliceRequest({
      kind: 'existing',
      source: {
        audioBuffer: sample.audioBuffer,
        file: sample.file,
        existingIndex: index,
        metadata: {
          format,
          sampleRate: sample.audioBuffer.sampleRate,
          sourceSampleRate: sample.originalSampleRate,
          decodedSampleRate: sample.decodedSampleRate,
          resampled: sample.resampled,
          bitDepth: sample.originalBitDepth,
          channels: sample.audioBuffer.numberOfChannels,
          sourceChannels: sample.originalChannels,
          duration: sample.duration ?? sample.audioBuffer.duration,
          audioBuffer: sample.audioBuffer,
          fileSize: sample.fileSize ?? sample.file.size,
          midiNote: 60,
          loopStart: 0,
          loopEnd: sample.audioBuffer.duration,
          hasLoopData: false,
          isFloat: sample.isFloat,
        },
      },
    });
  };

  const applyPreparedSlices = (operationId: string, prepared: PreparedSliceApplication) => {
    dispatch({ type: 'COMMIT_PREPARED_SLICES', payload: { operationId, prepared } });
  };

  // The change is committed before anything else, so the dialog always closes;
  // a failed library-flag write is reported as a warning about the flag, never as a failed change.
  // A change that was refused, because another project came first, has no consequences.
  const commitThenFinish = async (action: AppAction, title: string) => {
    flushSync(() => {
      dispatch(action);
      // In the same step, since a reset is a new project, and nothing was closed by that.
      closeQuestion();
    });
    const refused = wasRefused(currentStateRef.current, askedIn);
    try {
      // Reset saved to library flag since we're starting fresh
      if (!refused) await sessionStorageIndexedDB.resetSavedToLibraryFlag();
    } catch {
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: crypto.randomUUID(),
          type: 'warning',
          title,
          message:
            'The change was applied. This browser could not update its saved-to-library marker, so the library status shown for this instrument may be out of date.',
        },
      });
    }
  };

  const handleClearAll = async () => {
    setConfirmDialog({
      isOpen: true,
      message:
        'Remove all sounds from this instrument? Its settings stay unchanged. Back up your project first if you need to keep a copy.',
      removes: { type: 'CLEAR_ALL_DRUM_SAMPLES' },
      onConfirm: async () => {
        // Clear all samples and reset to 24 slots
        const action = { type: 'CLEAR_ALL_DRUM_SAMPLES', projectGeneration: askedIn } as const;
        setSelection((current) => ({ ...current, byPerson: false }));
        await commitThenFinish(action, 'all sounds removed');
      },
    });
  };

  const handleResetAll = async () => {
    setConfirmDialog({
      isOpen: true,
      message:
        'Reset the whole instrument? This removes all sounds, discards any imported preset data, and resets its name and all its settings to factory values, also those of the download window. Back up your project first if you need to keep a copy.',
      removes: { type: 'CLEAR_ALL_DRUM_SAMPLES' },
      onConfirm: async () => {
        const payload = drumInstrumentResetActions();
        await commitThenFinish(
          { type: 'BATCH_EDIT', payload, projectGeneration: askedIn },
          'instrument reset',
        );
      },
    });
  };

  const handleOpenRecording = (
    targetIndex: number | null = null,
    start: RecordingStart = 'one',
  ) => {
    const current = targetIndex === null ? undefined : state.drumSamples[targetIndex];
    setRecordingModal({
      isOpen: true,
      start,
      target: {
        kind: 'drum',
        ...(targetIndex === null
          ? {}
          : {
              padIndex: targetIndex,
              expected: { audioBuffer: current?.audioBuffer ?? null, file: current?.file ?? null },
            }),
      },
    });
  };

  const handleCloseRecording = () => {
    setRecordingModal((current) => ({ ...current, isOpen: false }));
  };

  useEffect(() => {
    if (!recorderRequest || consumedRecorderRequest.current === recorderRequest.id) return;
    consumedRecorderRequest.current = recorderRequest.id;
    setRecordingModal({ isOpen: true, target: { kind: 'drum' }, start: recorderRequest.start });
    onRecorderRequestConsumed?.();
  }, [recorderRequest, onRecorderRequestConsumed]);

  const hasMultipleLoadedSamples = state.drumSamples.filter((s) => s && s.isLoaded).length > 1;
  const selected = state.drumSamples[selectedSampleIndex];
  const loadedCount = state.drumSamples.slice(0, 24).filter((item) => item?.isLoaded).length;
  const withoutPad = state.drumSamples.slice(DRUM_PADS).filter((item) => item?.isLoaded).length;
  const showSound = !showSources && workspaceView === 'focus';
  const [looksAtFiles] = useContext(LookAtFilesContext);
  const changed =
    changedKitSettings(state.drumSettings) +
    Number(looksAtFiles) +
    (showSound ? changedSoundSettings(selected) : 0);
  const move = (
    <DrumMove
      selectedIndex={selectedSampleIndex}
      onMoved={(index) => {
        selectSample(index);
        focusSound.current = true;
      }}
    />
  );
  // The table shows only pads, so there the waiting sounds have the way to a pad with them.
  const waiting = (
    <WaitingSounds
      selectedIndex={selectedSampleIndex}
      canListen={showSound}
      onSelect={selectSample}
    >
      {!showSound && selectedSampleIndex >= DRUM_PADS && move}
    </WaitingSounds>
  );
  const showKit = () => setView(hasLoadedSamples ? null : 'kit');
  const sources = [
    ['Audio files', 'one or many', () => filesInputRef.current?.click()],
    ['Record a whole kit', 'all pads in one go', () => handleOpenRecording(null, 'kit')],
    ['Record one sound', 'microphone or input', () => handleOpenRecording()],
    ['Slice a recording', 'finds the hits', () => sliceSourceInputRef.current?.click()],
  ] as const;
  const links = [
    ['Folder', () => directoryInputRef.current?.click()],
    [
      'Library',
      () => window.dispatchEvent(new CustomEvent('opstudio-open-workspace', { detail: 'library' })),
    ],
    ['Project backup', () => window.dispatchEvent(new CustomEvent('opstudio-open-project'))],
    ['OP-1 preset', () => op1InputRef.current?.click()],
    [hasLoadedSamples ? 'Back to the kit' : 'Open the empty kit', showKit],
  ] as const;
  return (
    <div className="studio-editor-root drum-design" data-filled={hasLoadedSamples}>
      {resampleConsentDialog}
      {/* The hidden file fields of the sources. */}
      <input
        ref={op1InputRef}
        type="file"
        aria-label="choose OP-1 preset"
        accept=".aif,.aiff"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleOP1PresetImport(file);
          event.target.value = '';
        }}
      />
      <input
        ref={(input) => {
          directoryInputRef.current = input;
          input?.setAttribute('webkitdirectory', '');
        }}
        aria-label="choose drum sample folder"
        type="file"
        multiple
        accept={AUDIO_FILE_ACCEPT}
        style={{ display: 'none' }}
        onChange={(event) => {
          void handleAddUnassignedSamples(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        aria-label="choose drum audio files"
        accept={AUDIO_FILE_ACCEPT}
        style={{ display: 'none' }}
        onChange={(event) => {
          const files = [...(event.target.files || [])];
          void handleAddUnassignedSamples(files, chosenPad);
          event.target.value = '';
        }}
      />
      <input
        ref={sliceSourceInputRef}
        aria-label="choose audio to slice"
        type="file"
        accept=".wav,.aif,.aiff,audio/wav,audio/aiff"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) setSliceRequest({ kind: 'file', file });
          event.target.value = '';
        }}
      />
      <div className="drum-design-context">
        <span>OP—PATCHSTUDIO / DRUM KIT</span>
        <span>{loadedCount} / 24 pads loaded</span>
      </div>
      <header className="drum-design-heading">
        <h1 ref={headingRef} tabIndex={-1} data-editor-heading>
          {showSources ? 'where are your drum sounds?' : 'your drum kit'}
        </h1>
      </header>
      <p className="drum-design-lead">
        {showSources
          ? hasLoadedSamples
            ? 'Your kit stays as it is until you add sounds.'
            : 'Choose one. You can add more later.'
          : 'Press a pad to hear it. Its sound and edits stay together.'}
        {!showSources && withoutPad > 0 && (
          <strong>
            {' '}
            {withoutPad === 1 ? '1 sound has' : `${withoutPad} sounds have`} no pad yet. Look under
            Advanced.
          </strong>
        )}
      </p>
      {showSources && (
        <div className="drum-design-split">
          <DrumMachine />
          <section className="drum-design-well" aria-labelledby="drum-sources-title">
            <h2 id="drum-sources-title">add to your kit</h2>
            {sources.map(([name, hint, open]) => (
              <button key={name} type="button" onClick={open}>
                <span>{name}</span>
                <span>{hint} →</span>
              </button>
            ))}
            <div className="drum-text-actions">
              {links.map(([name, open]) => (
                <button key={name} type="button" onClick={open}>
                  {name} →
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
      <DrumKeyboardContainer
        hidden={showSources}
        onFileUpload={handleFileUpload}
        selectedSampleIndex={selectedSampleIndex}
        onSelectSample={selectSample}
      />
      {showSound && (
        <DrumFocusWorkspace
          selectedIndex={selectedSampleIndex}
          headingRef={soundHeadingRef}
          onAddSounds={() => setView('sources')}
          onFileUpload={handleFocusedFileUpload}
          onClear={handleClearSample}
          onRecord={handleOpenRecording}
        />
      )}
      {!showSources && workspaceView === 'table' && (
        <>
          <div className="drum-function-row">
            <DrumFunctionButton icon="add" onClick={() => setView('sources')}>
              Add sounds
            </DrumFunctionButton>
          </div>
          <DrumSampleTable
            onFileUpload={handleFileUpload}
            onFilesUpload={handleFilesUpload}
            onClearSample={handleClearSample}
            onRecordSample={(index) => handleOpenRecording(index)}
            onSliceSample={openExistingSlicer}
            selectedIndex={selectedSampleIndex}
            onSelectSample={selectSample}
          />
        </>
      )}
      <AdvancedSection changed={changed}>
        <div className="drum-advanced-content">
          {showSound && (
            <section aria-labelledby="drum-this-sound">
              <h2 id="drum-this-sound">This sound</h2>
              <DrumSoundSettings
                selectedIndex={selectedSampleIndex}
                onSelect={(index) => {
                  selectSample(index);
                  // There the button that was pressed can do no more.
                  if (index === 0 || index === DRUM_PADS - 1) focusSound.current = true;
                }}
                onSlice={openExistingSlicer}
              />
              {move}
              {waiting}
            </section>
          )}
          {!showSources && !showSound && waiting}
          <section aria-labelledby="drum-whole-kit">
            <h2 id="drum-whole-kit">Whole kit</h2>
            <div className="studio-view-switch" role="group" aria-label="Sample workspace view">
              {(['focus', 'table'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={workspaceView === item}
                  onClick={() => {
                    setWorkspaceView(item);
                    showKit();
                  }}
                >
                  {item === 'focus' ? 'Focus' : 'Table'}
                </button>
              ))}
            </div>
            <div className="studio-utility-actions" aria-label="Drum instrument actions">
              <button
                type="button"
                className="studio-utility-action"
                onClick={() => setBulkEditModal(true)}
                disabled={!hasMultipleLoadedSamples}
              >
                <i className="fas fa-pencil" aria-hidden="true" style={{ fontSize: '1rem' }}></i>
                Edit multiple sounds
              </button>
              <button
                type="button"
                className="studio-utility-action studio-utility-action--danger"
                onClick={handleClearAll}
                disabled={!hasLoadedSamples}
              >
                <i className="fas fa-trash" aria-hidden="true" style={{ fontSize: '1rem' }}></i>
                Clear all sounds
              </button>
              <button
                type="button"
                className="studio-utility-action studio-utility-action--danger"
                onClick={handleResetAll}
              >
                Reset whole instrument
              </button>
            </div>
            <LookAtFiles />
            <details className="studio-advanced-disclosure">
              <summary>
                Load by keyboard row <span>files for the lower or the upper row</span>
              </summary>
              <KeyboardRowLoader />
            </details>
            <details className="studio-advanced-disclosure">
              <summary>
                Preset and performance settings{' '}
                <span>
                  {state.drumSettings.presetSettings.playmode} · transpose{' '}
                  {state.drumSettings.presetSettings.transpose} · volume{' '}
                  {state.drumSettings.presetSettings.volume}%
                </span>
              </summary>
              <div>
                <DrumPresetSettings />
              </div>
            </details>

            <details className="studio-advanced-disclosure">
              <summary>
                Audio output and processing{' '}
                <span>
                  {state.drumSettings.audioFormat.toUpperCase()} ·{' '}
                  {state.drumSettings.sampleRate
                    ? `${state.drumSettings.sampleRate / 1000} kHz`
                    : 'original sample rate'}{' '}
                  ·{' '}
                  {state.drumSettings.bitDepth
                    ? `${state.drumSettings.bitDepth}-bit`
                    : 'original bit depth'}{' '}
                  ·{' '}
                  {state.drumSettings.channels === 1
                    ? 'mono'
                    : state.drumSettings.channels === 2
                      ? 'stereo'
                      : 'original channels'}
                </span>
              </summary>
              <div>
                <ProcessingButton instrument="drum" focusedIndex={selectedSampleIndex} />
                <AudioProcessingSection
                  type="drum"
                  sampleRate={state.drumSettings.sampleRate}
                  bitDepth={state.drumSettings.bitDepth}
                  channels={state.drumSettings.channels}
                  onSampleRateChange={handleSampleRateChange}
                  onBitDepthChange={handleBitDepthChange}
                  onChannelsChange={handleChannelsChange}
                  samples={state.drumSamples}
                  normalize={state.drumSettings.normalize}
                  normalizeLevel={state.drumSettings.normalizeLevel}
                  onNormalizeChange={handleNormalizeChange}
                  onNormalizeLevelChange={handleNormalizeLevelChange}
                  autoZeroCrossing={state.drumSettings.autoZeroCrossing}
                  onAutoZeroCrossingChange={() => {
                    dispatch({ type: 'APPLY_ZERO_CROSSING_TO_ALL_DRUM_SAMPLES' });
                  }}
                  onResetAudioSettingsConfirm={handleResetAudioSettingsConfirm}
                />
              </div>
            </details>

            <StudioDemoLoader onSelected={(index) => setSelection({ index, byPerson: false })} />
          </section>
        </div>
      </AdvancedSection>

      {/* Confirmation Modal */}
      <ConfirmationModal
        isOpen={confirmDialog.isOpen}
        message={questionText(state, confirmDialog)}
        onConfirm={confirmDialog.onConfirm}
        onCancel={closeQuestion}
      />

      {/* Recording Modal */}
      <RecordingModal
        isOpen={recordingModal.isOpen}
        onClose={handleCloseRecording}
        instrument="drum"
        target={recordingModal.target}
        returnRef={headingRef}
        start={recordingModal.start}
      />

      {/* Bulk Edit Modal */}
      <DrumBulkEditModal isOpen={bulkEditModal} onClose={() => setBulkEditModal(false)} />
      <SliceAudioModal
        isOpen={sliceRequest !== null}
        request={sliceRequest}
        existingSamples={state.drumSamples}
        projectAssets={[...state.drumSamples, ...state.multisampleFiles]}
        midiNoteMapping={state.midiNoteMapping}
        commitResult={state.sliceCommitResult}
        onClose={() => setSliceRequest(null)}
        onApply={applyPreparedSlices}
      />
    </div>
  );
}
