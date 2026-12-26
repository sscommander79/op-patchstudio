import { ProcessingButton } from '../common/ProcessingDialog';
import {
  validateMultisampleZones,
  multisampleAuditionRanges,
  zoneConflictMessages,
} from '../../utils/multisampleZones';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { useAppContext, type AppAction } from '../../context/AppContext';
import { ConfirmationModal } from '../common/ConfirmationModal';
import {
  RecordingModal,
  type RecordingStart,
  type RecordingTarget,
} from '../common/RecordingModal';
import { AudioProcessingSection } from '../common/AudioProcessingSection';
import { ErrorDisplay } from '../common/ErrorDisplay';
import { MultisampleSampleTable } from './MultisampleSampleTable';
import { MultisamplePresetSettings } from './MultisamplePresetSettings';
import { VirtualMidiKeyboard } from './VirtualMidiKeyboard';
import { MultisampleZoneMap } from './MultisampleZoneMap';
import { useFileUpload } from '../../hooks/useFileUpload';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { midiNoteToString } from '../../utils/audio';
import { framesToSeconds, normalizeSecondRanges } from '../../utils/loopEditing';
import { cookieUtils, COOKIE_KEYS } from '../../utils/cookies';
import { sessionStorageIndexedDB } from '../../utils/sessionStorageIndexedDB';
import { questionText } from '../../utils/removalQuestion';
import { wasRefused } from '../../utils/windowClosedNotice';
import { ToggleSwitch } from '../common/ToggleSwitch';
import { AUDIO_CONSTANTS } from '../../utils/constants';
import { multisampleInstrumentResetActions } from '../../utils/instrumentReset';
import { useAudioImport } from '../common/AudioImportContext';
import { AUDIO_FILE_ACCEPT } from '../../utils/audioFormats';
import { AdvancedSection } from '../common/AdvancedSection';
import { MultisampleFocusWorkspace } from './MultisampleFocusWorkspace';
import { MultisampleRecordingSettings } from './MultisampleRecordingSettings';
import { useInTopDialog } from '../../hooks/useOwnedDialog';
import { useOpenedProject } from '../../hooks/useOpenedProject';
import { useRecordingPreview } from '../../hooks/useRecordingPreview';
import {
  changedInstrumentAudioSettings,
  changedLoop,
  changedPresetSettings,
} from '../../utils/changedInstrumentSettings';
import type { RecorderRequest } from '../common/MainTabs';

export function MultisampleTool({
  recorderRequest,
  onRecorderRequestConsumed,
}: {
  recorderRequest?: RecorderRequest | null;
  onRecorderRequestConsumed?: () => void;
} = {}) {
  const { state, dispatch } = useAppContext();
  const audioImport = useAudioImport();
  const zoneValidation = validateMultisampleZones(state.multisampleFiles);
  const consumedRecorderRequest = useRef<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { handleMultisampleUpload, clearMultisampleFile, resampleConsentDialog } = useFileUpload();
  const { playWithADSR, releaseNote, stopAllNotes } = useAudioPlayer();
  /** Counts the voices of the keys, so that no two of them share a name. */
  const startedVoices = useRef(0);
  const pendingNoteStarts = useRef(new Map<number, Set<AbortController>>());
  useEffect(() => {
    const pending = pendingNoteStarts.current;
    return () => {
      pending.forEach((controllers) => controllers.forEach((controller) => controller.abort()));
      pending.clear();
    };
  }, []);
  const audioFileInputRef = useRef<HTMLInputElement>(null);
  const browseInputRef = useRef<HTMLInputElement>(null);
  const directoryInputRef = useRef<HTMLInputElement>(null);
  const browseFilesRef = useRef<(() => void) | null>(null);
  const silenceTable = useRef<(() => void) | null>(null);
  const [workspaceView, setWorkspaceView] = useState<'focus' | 'table'>('focus');
  const [selectedIndex, setSelectedIndex] = useState(state.selectedMultisample ?? 0);
  const selectedAssetRef = useRef<(typeof state.multisampleFiles)[number] | undefined>(
    state.multisampleFiles[selectedIndex],
  );
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    message: string;
    removes?: AppAction;
    onConfirm: () => void | Promise<void>;
  }>({ isOpen: false, message: '', onConfirm: async () => {} });
  const closeQuestion = () =>
    setConfirmDialog({ isOpen: false, message: '', onConfirm: async () => {} });
  /**
   * The project that the question is about. Its yes counts for no other one, but for the sounds that
   * are there by then, because files can arrive while it is open.
   */
  const askedIn = useOpenedProject(confirmDialog.isOpen, closeQuestion);
  const latestState = useRef(state);
  latestState.current = state;
  // Another project also drops the empty key that sounds were meant for.
  useEffect(() => setTargetMidiNote(null), [state.projectGeneration]);
  // The button that removed a sound can be gone or can do no more, so the focus goes to the heading.
  const headingInTop = useInTopDialog(headingRef);
  const focusHeading = useRef<{ unlessRefusedIn?: number } | null>(null);
  useEffect(() => {
    if (!focusHeading.current || !headingInTop) return;
    const { unlessRefusedIn } = focusHeading.current;
    focusHeading.current = null;
    if (unlessRefusedIn !== undefined && wasRefused(latestState.current, unlessRefusedIn)) return;
    headingRef.current?.focus();
  }, [headingInTop, confirmDialog.isOpen]);
  const [recordingModal, setRecordingModal] = useState<{
    isOpen: boolean;
    target: RecordingTarget;
    start: RecordingStart;
  }>({ isOpen: false, target: { kind: 'multisample' }, start: 'instrument' });

  const [targetMidiNote, setTargetMidiNote] = useState<number | null>(null);
  const [selectedMidiChannel, setSelectedMidiChannel] = useState(() => {
    const saved = localStorage.getItem('midi-channel');
    return saved ? parseInt(saved, 10) : 1;
  });
  const selectZone = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      selectedAssetRef.current = state.multisampleFiles[index];
      dispatch({ type: 'SET_SELECTED_MULTISAMPLE', payload: index });
    },
    [dispatch, state.multisampleFiles],
  );
  useEffect(() => {
    const files = state.multisampleFiles;
    if (!files.length) {
      selectedAssetRef.current = undefined;
      if (selectedIndex !== 0) setSelectedIndex(0);
      if (state.selectedMultisample != null)
        dispatch({ type: 'SET_SELECTED_MULTISAMPLE', payload: null });
      return;
    }
    const selected = selectedAssetRef.current;
    let resolved = selected
      ? files.findIndex(
          (file) =>
            file === selected ||
            (file.file === selected.file && file.audioBuffer === selected.audioBuffer),
        )
      : -1;
    if (resolved < 0)
      resolved =
        state.selectedMultisample !== null &&
        state.selectedMultisample !== undefined &&
        state.selectedMultisample >= 0 &&
        state.selectedMultisample < files.length
          ? state.selectedMultisample
          : Math.min(selectedIndex, files.length - 1);
    selectedAssetRef.current = files[resolved];
    if (resolved !== selectedIndex) setSelectedIndex(resolved);
    if (state.selectedMultisample !== resolved)
      dispatch({ type: 'SET_SELECTED_MULTISAMPLE', payload: resolved });
  }, [dispatch, state.multisampleFiles, state.selectedMultisample, selectedIndex]);

  // Get pin state from context
  const { isMultisampleKeyboardPinned } = state;

  const handleTogglePin = useCallback(() => {
    dispatch({ type: 'TOGGLE_MULTISAMPLE_KEYBOARD_PIN' });
  }, [dispatch]);

  // Effect to save pin state to cookies
  useEffect(() => {
    try {
      cookieUtils.setCookie(
        COOKIE_KEYS.MULTISAMPLE_KEYBOARD_PINNED,
        String(isMultisampleKeyboardPinned),
      );
    } catch (error) {
      console.warn('Failed to save multisample keyboard pin state to cookie:', error);
    }
  }, [isMultisampleKeyboardPinned]);

  // Create a zone map for the multisamples
  const zoneMap = useMemo(() => {
    const map = new Map<number, { rootNote: number; pitchOffset: number }>();
    if (state.multisampleFiles.length === 0) {
      return map;
    }

    for (const range of multisampleAuditionRanges(state.multisampleFiles)) {
      for (let midiNote = range.lokey; midiNote <= range.hikey; midiNote++)
        map.set(midiNote, { rootNote: range.rootNote, pitchOffset: midiNote - range.rootNote });
    }
    return map;
  }, [state.multisampleFiles]);

  const handleSampleRateChange = (value: string) => {
    dispatch({ type: 'SET_MULTISAMPLE_SAMPLE_RATE', payload: parseInt(value, 10) });
  };

  const handleBitDepthChange = (value: string) => {
    dispatch({ type: 'SET_MULTISAMPLE_BIT_DEPTH', payload: parseInt(value, 10) });
  };

  const handleChannelsChange = (value: string) => {
    dispatch({ type: 'SET_MULTISAMPLE_CHANNELS', payload: parseInt(value, 10) });
  };

  const handleNormalizeChange = (enabled: boolean) => {
    dispatch({ type: 'SET_MULTISAMPLE_NORMALIZE', payload: enabled });
  };

  const handleNormalizeLevelChange = (level: number) => {
    dispatch({ type: 'SET_MULTISAMPLE_NORMALIZE_LEVEL', payload: level });
  };

  const handleGainChange = (gain: number) => {
    dispatch({ type: 'SET_MULTISAMPLE_GAIN', payload: gain });
  };

  const handleCutAtLoopEndChange = (enabled: boolean) => {
    dispatch({ type: 'SET_MULTISAMPLE_CUT_AT_LOOP_END', payload: enabled });
  };

  const handleResetAudioSettingsConfirm = () => {
    setConfirmDialog({
      isOpen: true,
      message: 'are you sure you want to reset all audio processing settings to defaults?',
      onConfirm: () => {
        dispatch({
          type: 'BATCH_EDIT',
          payload: [
            { type: 'SET_MULTISAMPLE_SAMPLE_RATE', payload: 0 },
            { type: 'SET_MULTISAMPLE_BIT_DEPTH', payload: 0 },
            { type: 'SET_MULTISAMPLE_CHANNELS', payload: 0 },
            { type: 'SET_MULTISAMPLE_NORMALIZE', payload: false },
            {
              type: 'SET_MULTISAMPLE_NORMALIZE_LEVEL',
              payload: AUDIO_CONSTANTS.MULTISAMPLE_NORMALIZATION_LEVEL,
            },
            { type: 'SET_MULTISAMPLE_CUT_AT_LOOP_END', payload: false },
            { type: 'SET_MULTISAMPLE_GAIN', payload: 0 },
          ],
          projectGeneration: askedIn,
        });
        closeQuestion();
      },
    });
  };

  const handleFilesSelected = async (files: File[]) => {
    if (audioImport) audioImport.beginFiles(files, { instrument: 'multisample' });
    else for (const file of files) await handleMultisampleUpload(file);
  };

  /** `chosen` is the zone as it was when the file chooser was opened for it. */
  const handleFileUpload = async (
    index: number,
    file: File,
    chosen = state.multisampleFiles[index],
  ) => {
    try {
      const root = chosen?.rootNote;
      if (audioImport)
        audioImport.beginFiles([file], {
          instrument: 'multisample',
          multisampleRoot: root,
          multisampleZone: chosen?.included === false ? chosen : undefined,
        });
      else await handleMultisampleUpload(file, root);
    } catch (error) {
      console.error('Error uploading file:', error);
    }
  };

  const handleClearSample = (index: number) => {
    const chosen = state.multisampleFiles[index];
    setConfirmDialog({
      isOpen: true,
      message: 'are you sure you want to clear this sample?',
      removes: { type: 'CLEAR_MULTISAMPLE_FILE', payload: index, expected: chosen },
      onConfirm: async () => {
        clearMultisampleFile(index, chosen, askedIn);
        focusHeading.current = {};
        closeQuestion();
      },
    });
  };

  // The change is committed before anything else, so the dialog always closes;
  // a failed library-flag write is reported as a warning about the flag, never as a failed change.
  // A change that was refused, because another project came first, has no consequences.
  const commitThenFinish = async (action: AppAction, title: string) => {
    focusHeading.current = { unlessRefusedIn: askedIn };
    flushSync(() => {
      dispatch(action);
      // In the same step, since a reset is a new project, and nothing was closed by that.
      closeQuestion();
    });
    const refused = wasRefused(latestState.current, askedIn);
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
      removes: { type: 'CLEAR_ALL_MULTISAMPLE_FILES' },
      onConfirm: async () => {
        const action = { type: 'CLEAR_ALL_MULTISAMPLE_FILES', projectGeneration: askedIn } as const;
        await commitThenFinish(action, 'all sounds removed');
      },
    });
  };

  const handleResetAll = async () => {
    setConfirmDialog({
      isOpen: true,
      message:
        'Reset the whole instrument? This removes all sounds, discards any imported preset data, and resets its name and all its settings to factory values, also those of the download window. Back up your project first if you need to keep a copy.',
      removes: { type: 'CLEAR_ALL_MULTISAMPLE_FILES' },
      onConfirm: async () => {
        const payload = multisampleInstrumentResetActions();
        await commitThenFinish(
          { type: 'BATCH_EDIT', payload, projectGeneration: askedIn },
          'instrument reset',
        );
      },
    });
  };

  const chosenIndex = Math.min(selectedIndex, Math.max(0, state.multisampleFiles.length - 1));
  const chosen = workspaceView === 'focus' ? state.multisampleFiles[chosenIndex] : undefined;
  const preview = useRecordingPreview(chosen);
  const { stop: stopPreview, stopSuggestion } = preview;
  const handleOpenRecording = useCallback(
    (targetIndex: number | null, start: RecordingStart) => {
      // Also one that is still being prepared, which would sound into the recording.
      stopPreview();
      silenceTable.current?.();
      stopAllNotes();
      const current = targetIndex === null ? undefined : state.multisampleFiles[targetIndex];
      setRecordingModal({
        isOpen: true,
        target: {
          kind: 'multisample',
          ...(current?.included === false
            ? // It holds no key, so only the zone itself can say which one is meant.
              { rootNote: current.rootNote, zone: current }
            : current
              ? {
                  rootNote: current.rootNote,
                  expected: { audioBuffer: current.audioBuffer, file: current.file },
                  expectedOccupants: state.multisampleFiles
                    .filter((zone) => zone.included !== false && zone.rootNote === current.rootNote)
                    .map(({ file, audioBuffer }) => ({ file, audioBuffer })),
                }
              : {}),
        },
        start,
      });
    },
    [state.multisampleFiles, stopAllNotes, stopPreview],
  );

  const handleCloseRecording = () => {
    // The target holds the zone that was replaced, with its audio.
    setRecordingModal((current) => ({
      ...current,
      isOpen: false,
      target: { kind: 'multisample' },
    }));
  };

  useEffect(() => {
    if (!recorderRequest || consumedRecorderRequest.current === recorderRequest.id) return;
    consumedRecorderRequest.current = recorderRequest.id;
    handleOpenRecording(null, recorderRequest.start);
    onRecorderRequestConsumed?.();
  }, [handleOpenRecording, onRecorderRequestConsumed, recorderRequest]);

  const handleAudioFileImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      setTargetMidiNote(null);
      return;
    }

    // Reset the input so the same file can be selected again
    event.target.value = '';

    if (targetMidiNote !== null) {
      try {
        // Here, we manually create the payload for handleMultisampleUpload
        // so we can set the rootNote BEFORE it goes into the context and gets sorted.
        if (audioImport)
          audioImport.beginFiles([file], {
            instrument: 'multisample',
            multisampleRoot: targetMidiNote,
          });
        else await handleMultisampleUpload(file, targetMidiNote);
        setTargetMidiNote(null);
      } catch (error) {
        console.error('Error uploading file for MIDI note assignment:', error);
        setTargetMidiNote(null);
      }
    }
  };

  // React has no event for a file window that is closed without a choice.
  const connectKeyFileInput = useCallback((input: HTMLInputElement | null) => {
    audioFileInputRef.current = input;
    input?.addEventListener('cancel', () => setTargetMidiNote(null));
  }, []);

  // Handler for clicking an assigned key
  const handleKeyClick = useCallback(
    async (midiNote: number) => {
      const zoneInfo = zoneMap.get(midiNote);
      if (!zoneInfo) return;

      const { rootNote, pitchOffset } = zoneInfo;

      // Find the sample that is the root for this zone
      const rootSample = state.multisampleFiles.find(
        (f) => f.included !== false && f.rootNote === rootNote,
      );

      if (rootSample && rootSample.audioBuffer) {
        const controller = new AbortController();
        const pending = pendingNoteStarts.current.get(midiNote) ?? new Set<AbortController>();
        pending.add(controller);
        pendingNoteStarts.current.set(midiNote, pending);
        try {
          // Apply pitch shifting
          const playbackRate = Math.pow(2, pitchOffset / 12);

          // Get ADSR settings from current multisample settings (which includes defaults and user adjustments)
          const adsrSettings = state.multisampleSettings.ampEnvelope;

          // Get play mode from current multisample settings
          const playMode = state.multisampleSettings.playmode;

          // Use the ADSR-enabled audio player
          const noteId = `multisample-${midiNote}-${++startedVoices.current}`;
          const { sampleRate } = rootSample.audioBuffer;
          // The same frames that Focus plays and the export writes.
          const { sample, loop } = normalizeSecondRanges(
            rootSample.audioBuffer.length,
            sampleRate,
            { start: rootSample.inPoint, end: rootSample.outPoint },
            { start: rootSample.loopStart, end: rootSample.loopEnd },
          );
          await playWithADSR(rootSample.audioBuffer, noteId, {
            signal: controller.signal,
            playbackRate,
            gain: state.multisampleSettings.gain || 0,
            pan: 0, // No pan control for multisample
            adsr: adsrSettings,
            playMode: playMode as 'poly' | 'mono' | 'legato',
            velocity: 127, // Full velocity for keyboard clicks
            // Loop settings
            loopEnabled: state.multisampleSettings.loopEnabled,
            loopOnRelease: state.multisampleSettings.loopOnRelease,
            loopStart: framesToSeconds(loop.start, sampleRate),
            loopEnd: framesToSeconds(loop.end, sampleRate),
            inFrame: sample.start,
            outFrame: sample.end,
          });
        } catch (error) {
          console.error('Error playing pitched sample:', error);
        } finally {
          pending.delete(controller);
          if (!pending.size && pendingNoteStarts.current.get(midiNote) === pending)
            pendingNoteStarts.current.delete(midiNote);
        }
      }
    },
    [
      zoneMap,
      state.multisampleFiles,
      playWithADSR,
      state.multisampleSettings.gain,
      state.multisampleSettings.ampEnvelope,
      state.multisampleSettings.playmode,
      state.multisampleSettings.loopEnabled,
      state.multisampleSettings.loopOnRelease,
    ],
  );

  // Handler for releasing a key (for ADSR release phase)
  const handleKeyRelease = useCallback(
    (midiNote: number) => {
      // A release can precede async audio-context initialization and voice registration.
      pendingNoteStarts.current.get(midiNote)?.forEach((controller) => controller.abort());
      pendingNoteStarts.current.delete(midiNote);
      // Release all notes that match this MIDI note (could be multiple if same note played multiple times)
      // The audio player will handle finding and releasing the correct note(s)
      // We'll try all possible noteIds for this midiNote
      // (multisample-60-<count>)
      // With the dash: note 6 is not the start of notes 60 to 69.
      const activeNotes = window.opPatchstudioActiveNotes || [];
      if (Array.isArray(activeNotes)) {
        activeNotes
          .filter((id: string) => id.startsWith(`multisample-${midiNote}-`))
          .forEach((id: string) => releaseNote(id));
      } else {
        // Fallback: try to release any note that starts with the correct pattern
        // Since we can't access the global active notes, we'll use a pattern approach
        // The audio player will find and release all notes starting with this pattern
        releaseNote(`multisample-${midiNote}-`);
      }
    },
    [releaseNote],
  );

  // Empty keys become the current import target. The nearby Add action opens the chooser.
  const handleUnassignedKeyClick = useCallback((midiNote: number) => {
    setTargetMidiNote(midiNote);
  }, []);

  // Handler for dropping files onto keys
  const handleKeyDrop = useCallback(
    async (midiNote: number, files: File[]) => {
      // Handle drag and drop onto specific MIDI keys
      if (files.length > 0) {
        if (audioImport)
          audioImport.beginFiles(files, { instrument: 'multisample', multisampleRoot: midiNote });
        else await handleMultisampleUpload(files[0], midiNote);
      }
    },
    [audioImport, handleMultisampleUpload],
  );

  const hasLoadedSamples = state.multisampleFiles.length > 0;
  const settings = state.multisampleSettings;
  // Without a chosen recording in view, its loop switch stands among the preset settings.
  const loopInPreset = !chosen;
  const changed =
    (chosen?.included === false ? 1 : 0) +
    (state.midiNoteMapping === 'C3' ? 0 : 1) +
    (loopInPreset && changedLoop(settings, state.multisampleFiles) ? 1 : 0) +
    changedPresetSettings(settings) +
    changedInstrumentAudioSettings(settings);
  return (
    <div className="studio-editor-root">
      {resampleConsentDialog}
      {/* Separate input for audio files from MIDI key clicks */}
      <input
        ref={connectKeyFileInput}
        type="file"
        accept={AUDIO_FILE_ACCEPT}
        onChange={handleAudioFileImport}
        style={{ display: 'none' }}
      />
      <input
        ref={(input) => {
          directoryInputRef.current = input;
          input?.setAttribute('webkitdirectory', '');
        }}
        aria-label="choose multisample folder"
        type="file"
        multiple
        accept={AUDIO_FILE_ACCEPT}
        onChange={(event) => {
          void handleFilesSelected(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
        style={{ display: 'none' }}
      />
      <input
        ref={browseInputRef}
        aria-label="choose multisample audio files"
        type="file"
        multiple
        accept={AUDIO_FILE_ACCEPT}
        onChange={(event) => {
          void handleFilesSelected(Array.from(event.target.files ?? []));
          event.target.value = '';
        }}
        style={{ display: 'none' }}
      />

      <div className="studio-instrument-grid studio-editor-stage studio-editor-stage--multisample">
        <div className="studio-performance-column studio-performance-column--multisample">
          <div className="studio-performance-body">
            <ErrorDisplay message={state.error || ''} />

            <div className="studio-keyboard-positioner">
              {zoneConflictMessages(state.multisampleFiles, (root) =>
                midiNoteToString(root, state.midiNoteMapping),
              ).map((message) => (
                <p role="alert" key={message}>
                  {message}
                </p>
              ))}
              <VirtualMidiKeyboard
                conflictNotes={zoneValidation.conflicts.map((conflict) => conflict.rootNote)}
                assignedNotes={Array.from(zoneMap.keys())}
                rootNotes={state.multisampleFiles.map((file) => file.rootNote)}
                selectedRoot={state.multisampleFiles[selectedIndex]?.rootNote}
                onKeyClick={handleKeyClick} // Pass the handler directly so source is respected
                onKeyRelease={handleKeyRelease} // Add release handler for ADSR
                onUnassignedKeyClick={handleUnassignedKeyClick}
                onKeyDrop={handleKeyDrop}
                loadedSamplesCount={state.multisampleFiles.length}
                isPinned={isMultisampleKeyboardPinned}
                onTogglePin={handleTogglePin}
                selectedMidiChannel={selectedMidiChannel}
                onMidiChannelChange={(channel) => {
                  setSelectedMidiChannel(channel);
                  localStorage.setItem('midi-channel', channel.toString());
                }}
                isActive={state.currentTab === 'multisample' && !recordingModal.isOpen}
              />
            </div>
            <MultisampleZoneMap zones={state.multisampleFiles} mapping={state.midiNoteMapping} />
            <div className="studio-creative-actions studio-editor-command-bar">
              <button
                type="button"
                className="studio-button-primary"
                onClick={() =>
                  targetMidiNote === null
                    ? browseInputRef.current?.click()
                    : audioFileInputRef.current?.click()
                }
              >
                Add sounds{targetMidiNote === null ? '' : ` to MIDI ${targetMidiNote}`}
              </button>
              <button
                type="button"
                className="studio-button-secondary"
                data-studio-open-recording="multisample"
                onClick={() => handleOpenRecording(null, 'instrument')}
              >
                Record
              </button>
            </div>
          </div>
        </div>

        <div className="studio-editor-column studio-editor-column--multisample">
          {/* Sample Management Section */}
          <div className="studio-management-panel">
            {/* Header */}
            <div className="studio-section-heading">
              <div className="studio-section-heading-title">
                <h3 ref={headingRef} tabIndex={-1} data-editor-heading>
                  Edit your recordings
                </h3>
              </div>
            </div>

            {/* Content */}
            <div className="studio-management-body">
              {workspaceView === 'focus' ? (
                <MultisampleFocusWorkspace
                  selectedIndex={chosenIndex}
                  preview={preview}
                  onSelect={selectZone}
                  onReplace={handleFileUpload}
                />
              ) : (
                <MultisampleSampleTable
                  onFileUpload={handleFileUpload}
                  onClearSample={handleClearSample}
                  onRecordSample={(index) => handleOpenRecording(index, 'one')}
                  onFilesSelected={handleFilesSelected}
                  onBrowseFilesRef={browseFilesRef}
                  silenceRef={silenceTable}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <AdvancedSection changed={changed} onClosed={stopSuggestion}>
        <div className="studio-instrument-advanced studio-advanced-disclosure">
          {chosen && (
            <section aria-labelledby="multisample-this-recording">
              <h2 id="multisample-this-recording">This recording</h2>
              <MultisampleRecordingSettings
                selectedIndex={chosenIndex}
                sample={chosen}
                preview={preview}
                onRecord={(index) => handleOpenRecording(index, 'one')}
                onClear={handleClearSample}
              />
            </section>
          )}
          <section aria-labelledby="multisample-all-recordings">
            <h2 id="multisample-all-recordings">All recordings</h2>
            <div className="studio-instrument-view">
              <div
                className="studio-view-switch"
                role="group"
                aria-label="Multisample workspace view"
              >
                {(['focus', 'table'] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={workspaceView === view}
                    onClick={() => setWorkspaceView(view)}
                  >
                    {view === 'focus' ? 'Focus' : 'Table'}
                  </button>
                ))}
              </div>
              <ToggleSwitch
                leftLabel="c3=60"
                rightLabel="c4=60"
                isRight={state.midiNoteMapping === 'C4'}
                onToggle={() =>
                  dispatch({
                    type: 'SET_MIDI_NOTE_MAPPING',
                    payload: state.midiNoteMapping === 'C3' ? 'C4' : 'C3',
                  })
                }
              />
              <small>
                C3 and C4 can both mean note 60. Choose the name that your keyboard uses.
              </small>
            </div>
            <div className="studio-utility-actions" aria-label="Multisample instrument actions">
              <button
                type="button"
                className="studio-utility-action"
                onClick={() => directoryInputRef.current?.click()}
              >
                Add a folder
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
            <MultisamplePresetSettings showLoopSwitch={loopInPreset} />
            <ProcessingButton instrument="multisample" focusedIndex={selectedIndex} />
            <AudioProcessingSection
              type="multisample"
              sampleRate={settings.sampleRate}
              bitDepth={settings.bitDepth}
              channels={settings.channels}
              onSampleRateChange={handleSampleRateChange}
              onBitDepthChange={handleBitDepthChange}
              onChannelsChange={handleChannelsChange}
              samples={state.multisampleFiles}
              normalize={settings.normalize}
              normalizeLevel={settings.normalizeLevel}
              onNormalizeChange={handleNormalizeChange}
              onNormalizeLevelChange={handleNormalizeLevelChange}
              onAutoZeroCrossingChange={() => {
                dispatch({ type: 'APPLY_ZERO_CROSSING_TO_ALL_MULTISAMPLE_FILES' });
              }}
              gain={settings.gain}
              onGainChange={handleGainChange}
              cutAtLoopEnd={settings.cutAtLoopEnd}
              onCutAtLoopEndChange={handleCutAtLoopEndChange}
              onResetAudioSettingsConfirm={handleResetAudioSettingsConfirm}
            />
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
        instrument="multisample"
        target={recordingModal.target}
        start={recordingModal.start}
        returnRef={headingRef}
      />
    </div>
  );
}
