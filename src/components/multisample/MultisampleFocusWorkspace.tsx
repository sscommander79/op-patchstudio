import { SampleRateNotice } from '../common/SampleRateNotice';
import { useMultisampleRootChoice } from './useMultisampleRootChoice';
import { validateMultisampleZones, zoneConflictLabel } from '../../utils/multisampleZones';
import { loopsByItself, ONLY_SOME_LOOP, onlySomeBringLoops } from '../../utils/fileLoops';
import { recordedNoteName } from './multisampleHelp';
import { useEffect, useRef, useState } from 'react';
import { useAppContext, type MultisampleFile } from '../../context/AppContext';
import { useOpenedSound } from '../../hooks/useOpenedProject';
import { useInTopDialog } from '../../hooks/useOwnedDialog';
import type { RecordingPreview } from '../../hooks/useRecordingPreview';
import { SmallWaveform } from '../common/SmallWaveform';
import { WaveformZoomModal } from '../common/WaveformZoomModal';

interface Props {
  selectedIndex: number;
  preview: RecordingPreview;
  onSelect: (index: number) => void;
  onReplace: (index: number, file: File, chosen?: MultisampleFile) => void;
}

/** The chosen recording, and what is done with it most. The rest is in Advanced. */
export function MultisampleFocusWorkspace({ selectedIndex, preview, onSelect, onReplace }: Props) {
  const { state, dispatch } = useAppContext();
  const { multisampleSettings: settings, midiNoteMapping } = state;
  const rootChoice = useMultisampleRootChoice();
  const conflicts = validateMultisampleZones(state.multisampleFiles).conflicts;
  const conflict = conflicts.find((item) => item.indices.includes(selectedIndex));
  const input = useRef<HTMLInputElement>(null);
  const replacing = useRef<MultisampleFile | undefined>(undefined);
  const sample = state.multisampleFiles[selectedIndex];
  const [changingKey, setChangingKey] = useState(false);
  const [trimOpen, setTrimOpen] = useState(false);
  const closeTrim = () => setTrimOpen(false);
  const {
    sound: trimmed,
    save,
    saveForAll,
  } = useOpenedSound(trimOpen, selectedIndex, closeTrim, 'multisample');
  useEffect(() => setChangingKey(false), [sample?.file, sample?.rootNote]);
  // The control with the focus goes when the key is chosen. A question about the key can come first.
  const changeKey = useRef<HTMLButtonElement>(null);
  const changeKeyInTop = useInTopDialog(changeKey);
  const [keyDone, setKeyDone] = useState(false);
  const finishKey = () => {
    setChangingKey(false);
    setKeyDone(true);
  };
  useEffect(() => {
    if (!keyDone || changingKey || !changeKeyInTop) return;
    setKeyDone(false);
    changeKey.current?.focus();
  }, [keyDone, changingKey, changeKeyInTop]);

  const noteName = (note: number) => recordedNoteName(note, midiNoteMapping);
  const loopLine = settings.loopEnabled
    ? settings.loopSetBy === 'files'
      ? 'On for all, because your files bring loops of their own.'
      : 'A held key repeats a part of the recording. Counts for all recordings.'
    : onlySomeBringLoops(state)
      ? ONLY_SOME_LOOP
      : 'Each recording plays once.';

  return (
    <section className="studio-focus studio-multisample-editor" aria-label="Chosen recording">
      {!sample ? (
        <div className="studio-empty-pad">
          <h3>No recordings yet</h3>
          <p>Add sounds or record one. Then play it on the keys.</p>
        </div>
      ) : (
        <>
          <div className="studio-focus-heading">
            <div>
              <h3>{sample.name}</h3>
              <SampleRateNotice sample={sample} />
            </div>
            <label>
              Recording
              <select
                aria-label="Selected recording"
                value={selectedIndex}
                onChange={(event) => onSelect(Number(event.target.value))}
              >
                {state.multisampleFiles.map((item, index) => (
                  <option key={`${item.name}-${index}`} value={index}>
                    {conflicts
                      .filter(({ indices }) => indices.includes(index))
                      .map((item) => `⚠ ${zoneConflictLabel(item)} · `)}
                    {item.included === false ? 'Not in the preset · ' : ''}
                    {item.name} · {noteName(item.rootNote)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {sample.audioBuffer && (
            <SmallWaveform
              darkSurface
              audioBuffer={sample.audioBuffer}
              height={116}
              inPoint={Math.round(sample.inPoint * sample.audioBuffer.sampleRate)}
              outPoint={Math.round(sample.outPoint * sample.audioBuffer.sampleRate)}
              {...(settings.loopEnabled && {
                loopStart: Math.round(sample.loopStart * sample.audioBuffer.sampleRate),
                loopEnd: Math.round(sample.loopEnd * sample.audioBuffer.sampleRate),
              })}
            />
          )}
          <input
            ref={input}
            type="file"
            hidden
            accept="audio/*,.wav,.aif,.aiff,.mp3,.m4a,.ogg,.flac"
            aria-label="Choose replacement multisample"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onReplace(selectedIndex, file, replacing.current);
              replacing.current = undefined;
              event.target.value = '';
            }}
          />
          <div className="studio-action-row">
            <button
              type="button"
              className="studio-button-primary"
              disabled={!sample.audioBuffer}
              onClick={preview.playing ? preview.stop : () => void preview.play()}
            >
              {preview.playing ? 'Stop' : 'Listen'}
            </button>
            <button
              type="button"
              className="studio-button-secondary"
              disabled={!sample.audioBuffer}
              onClick={() => {
                // The window plays sounds of its own, so nothing from here may go on under it.
                preview.stop();
                setTrimOpen(true);
              }}
            >
              Trim
            </button>
            <button
              type="button"
              className="studio-button-secondary"
              onClick={() => {
                replacing.current = sample;
                input.current?.click();
              }}
            >
              Replace
            </button>
          </div>
          <div className="studio-marker-group studio-key-assignment studio-assignment-line">
            {changingKey ? (
              <>
                <label>
                  Key{' '}
                  <select
                    aria-label="Key of this recording"
                    autoFocus
                    value={sample.rootNote}
                    onChange={(event) => {
                      const rootNote = Number(event.target.value);
                      if (!Number.isInteger(rootNote) || rootNote < 0 || rootNote > 127) return;
                      preview.stop();
                      rootChoice.request(selectedIndex, { rootNote, note: noteName(rootNote) });
                      finishKey();
                    }}
                  >
                    {Array.from({ length: 128 }, (_, note) => (
                      <option key={note} value={note}>
                        {noteName(note)}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="studio-button-secondary" onClick={finishKey}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <p>Key {noteName(sample.rootNote)}</p>
                {conflict && (
                  <p role="img" aria-label={`${zoneConflictLabel(conflict)} for ${sample.name}`}>
                    ⚠ {zoneConflictLabel(conflict)}. Change the key before you download.
                  </p>
                )}
                <button
                  ref={changeKey}
                  type="button"
                  className="studio-button-secondary"
                  onClick={() => setChangingKey(true)}
                >
                  Change key
                </button>
              </>
            )}
          </div>
          <div className="studio-marker-group studio-time-group">
            <label className="studio-loop-toggle">
              <input
                type="checkbox"
                role="switch"
                aria-describedby="multisample-loop-line"
                checked={settings.loopEnabled}
                onChange={(event) => {
                  preview.stop();
                  dispatch({
                    type: 'SET_MULTISAMPLE_LOOP_ENABLED',
                    payload: event.target.checked,
                  });
                }}
              />
              Looping
            </label>
            <small id="multisample-loop-line">{loopLine}</small>
          </div>
        </>
      )}
      <WaveformZoomModal
        isOpen={trimOpen}
        onClose={closeTrim}
        audioBuffer={trimmed?.audioBuffer ?? null}
        initialInPoint={trimmed?.inPoint ?? 0}
        initialOutPoint={trimmed?.outPoint ?? 0}
        initialLoopStart={trimmed?.loopStart ?? 0}
        initialLoopEnd={trimmed?.loopEnd ?? 0}
        initialCrossfade={trimmed?.loopCrossfade}
        loopEnabled={Boolean(trimmed && loopsByItself(settings, trimmed))}
        instrumentLoops={settings.loopEnabled}
        loopOnRelease={settings.loopOnRelease}
        gain={settings.gain}
        ampEnvelope={settings.ampEnvelope}
        onSave={(inPoint, outPoint, loopStart, loopEnd, loopCrossfade) => {
          save({
            inPoint,
            outPoint,
            loopStart: loopStart ?? trimmed?.loopStart,
            loopEnd: loopEnd ?? trimmed?.loopEnd,
            loopCrossfade,
          });
          closeTrim();
        }}
        onSaveForAll={saveForAll}
        saveForAllCount={
          state.multisampleFiles.filter((item) => item.isLoaded && item.audioBuffer).length
        }
        saveForAllScope="loaded multisample recordings"
      />
    </section>
  );
}
