import { SampleRateNotice } from '../common/SampleRateNotice';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useAppContext } from '../../context/AppContext';
import { trimmedFrames } from '../../utils/loopEditing';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { AUDIO_FILE_ACCEPT } from '../../utils/audioFormats';
import { capital, DRUM_PADS, namedPad } from '../../utils/drumLayout';
import { SmallWaveform } from '../common/SmallWaveform';
import { useOpenedSound } from '../../hooks/useOpenedSound';
import { DrumFunctionButton } from './DrumDesignPrimitives';
import { WaveformZoomModal } from '../common/WaveformZoomModal';

interface DrumFocusWorkspaceProps {
  selectedIndex: number;
  /** The name of the sound, which takes the focus when the control that had it is gone. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
  onAddSounds: () => void;
  onFileUpload: (index: number, file: File) => void;
  onClear: (index: number) => void;
  onRecord: (index: number) => void;
}

/** The chosen sound, and what is done with it most. The rest is in Advanced. */
export function DrumFocusWorkspace({
  selectedIndex,
  headingRef,
  onAddSounds,
  onFileUpload,
  onClear,
  onRecord,
}: DrumFocusWorkspaceProps) {
  const { state, dispatch } = useAppContext();
  const { play, stopCurrentPlayback } = useAudioPlayer();
  const [previewMessage, setPreviewMessage] = useState('');
  useEffect(() => stopCurrentPlayback, [stopCurrentPlayback]);
  const input = useRef<HTMLInputElement>(null);
  const [trimOpen, setTrimOpen] = useState(false);
  const trimmed = useOpenedSound(trimOpen, selectedIndex, () => setTrimOpen(false));
  const sample = state.drumSamples[selectedIndex];
  const audioBuffer = sample?.isLoaded ? sample.audioBuffer : null;
  // By its place, as everything here shows and plays it.
  const mapped = selectedIndex < DRUM_PADS;

  const listen = async () => {
    if (!sample || !audioBuffer) return;
    setPreviewMessage('');
    const started = await play(audioBuffer, {
      ...trimmedFrames(audioBuffer, sample),
      playbackRate: 2 ** (sample.transpose / 12),
      gain: sample.gain,
      pan: sample.pan,
      reverse: sample.reverse,
    });
    // Null: stopped or replaced before it could start, so there is nothing to say about it.
    if (started === null) return;
    setPreviewMessage(
      started ? `Playing ${sample.name}` : 'Could not play this sound. Try Listen again.',
    );
  };

  return (
    <section className="drum-compact-focus" aria-label="Focused sample editor">
      <input
        ref={input}
        type="file"
        hidden
        aria-label={`Choose audio for ${mapped ? `pad ${selectedIndex + 1}` : 'the selected sound without a pad'}`}
        accept={AUDIO_FILE_ACCEPT}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFileUpload(selectedIndex, file);
          event.target.value = '';
        }}
      />
      <div className="drum-selected-sound">
        <div className="drum-sound-identity">
          <p>{mapped ? capital(namedPad(selectedIndex)) : 'Without a pad'}</p>
          <h2 ref={headingRef} tabIndex={-1} title={sample?.name}>
            {sample?.isLoaded ? sample.name : 'No sound assigned'}
          </h2>
          <p>
            {sample?.isLoaded
              ? `${sample.inPoint.toFixed(3)}–${sample.outPoint.toFixed(3)} s`
              : 'Empty pad'}
          </p>
          <SampleRateNotice sample={sample} />
          <small>
            {sample?.isLoaded
              ? 'Kept range above. Full recording retained.'
              : 'Add a sound to this pad.'}
          </small>
        </div>
        <div className="drum-inspector-waveform">
          {sample && audioBuffer && (
            <SmallWaveform
              darkSurface
              audioBuffer={audioBuffer}
              height={130}
              inPoint={Math.round(sample.inPoint * audioBuffer.sampleRate)}
              outPoint={Math.round(sample.outPoint * audioBuffer.sampleRate)}
            />
          )}
        </div>
        <div className="drum-selected-actions">
          <DrumFunctionButton icon="play" disabled={!audioBuffer} onClick={() => void listen()}>
            Listen
          </DrumFunctionButton>
          {sample?.isLoaded && (
            <div className="drum-text-actions">
              <button type="button" onClick={() => onClear(selectedIndex)}>
                Remove →
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="drum-function-row">
        <DrumFunctionButton icon="add" onClick={onAddSounds}>
          Add sounds
        </DrumFunctionButton>
        <DrumFunctionButton
          icon="trim"
          disabled={!audioBuffer}
          onClick={() => {
            // The editor plays sounds of its own, so nothing from here may go on under it.
            stopCurrentPlayback();
            setPreviewMessage('');
            setTrimOpen(true);
          }}
        >
          Trim
        </DrumFunctionButton>
        <DrumFunctionButton
          icon="file"
          disabled={!sample?.isLoaded}
          onClick={() => input.current?.click()}
        >
          Replace
        </DrumFunctionButton>
        <DrumFunctionButton
          icon="record"
          disabled={!mapped}
          onClick={() => onRecord(selectedIndex)}
        >
          Record here
        </DrumFunctionButton>
      </div>
      {previewMessage && (
        <p role="status" className="drum-preview-status">
          {previewMessage}
        </p>
      )}
      <WaveformZoomModal
        isOpen={trimOpen}
        onClose={() => setTrimOpen(false)}
        audioBuffer={trimmed.sound?.audioBuffer ?? null}
        initialInPoint={trimmed.sound?.inPoint ?? 0}
        initialOutPoint={trimmed.sound?.outPoint ?? 0}
        reverse={trimmed.sound?.reverse ?? false}
        playbackRate={2 ** ((trimmed.sound?.transpose ?? 0) / 12)}
        gain={trimmed.sound?.gain ?? 0}
        onSave={(inPoint, outPoint) => {
          trimmed.save({ inPoint, outPoint, hasBeenEdited: true });
          setTrimOpen(false);
        }}
        onSaveForAll={(updates) => dispatch({ type: 'UPDATE_ALL_DRUM_SAMPLES', payload: updates })}
        saveForAllCount={
          state.drumSamples.filter((item) => item?.isLoaded && item.audioBuffer).length
        }
        saveForAllScope="loaded drum samples"
      />
    </section>
  );
}
