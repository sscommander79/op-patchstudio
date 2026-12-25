import { useEffect, useRef, useState } from 'react';
import { useAppContext, type DrumSample } from '../../context/AppContext';
import { useProjectEditGesture } from '../../hooks/useProjectEditGesture';
import { applyZeroCrossingToMarkers } from '../../utils/audio';
import { DRUM_PADS } from '../../utils/drumLayout';
import { DraftNumberInput } from '../common/DraftNumberInput';

const levels = [
  { key: 'transpose', name: 'Transpose', min: -48, max: 48, unit: ' semitones' },
  { key: 'gain', name: 'Gain', min: -30, max: 20, unit: ' dB' },
  { key: 'pan', name: 'Pan', min: -100, max: 100, unit: '' },
] as const;

/** Everything about the chosen sound that a first good result does not need. */
export function DrumSoundSettings({
  selectedIndex,
  onSelect,
  onSlice,
}: {
  selectedIndex: number;
  onSelect: (index: number, expectedAsset?: DrumSample) => void;
  onSlice: (index: number) => void;
}) {
  const { state, dispatch } = useAppContext();
  const [target, setTarget] = useState(0);
  const sample = state.drumSamples[selectedIndex];
  const audioBuffer = sample?.audioBuffer;
  // By its place, as everything here shows and plays it.
  const mapped = selectedIndex < DRUM_PADS;
  const withoutPad = state.drumSamples
    .map((item, index) => ({ item, index }))
    .filter(({ item, index }) => item?.isLoaded && index >= DRUM_PADS);
  const occupant = state.drumSamples[target];
  const [trim, setTrim] = useState({
    inPoint: sample?.inPoint ?? 0,
    outPoint: sample?.outPoint ?? 0,
  });
  // A blur clamps and commits in one tick, before the clamped value has rendered; the commit reads this ref, not the render's trim.
  const trimRef = useRef(trim);
  const setTrimValue = (patch: Partial<typeof trim>) => {
    trimRef.current = { ...trimRef.current, ...patch };
    setTrim(trimRef.current);
  };
  useEffect(() => {
    const stored = { inPoint: sample?.inPoint ?? 0, outPoint: sample?.outPoint ?? 0 };
    trimRef.current = stored;
    setTrim(stored);
  }, [sample?.audioBuffer, sample?.inPoint, sample?.outPoint]);
  const gesture = useProjectEditGesture(`focus-sample-${selectedIndex}`);
  const update = (updates: Partial<DrumSample>) =>
    dispatch({
      type: 'UPDATE_DRUM_SAMPLE',
      payload: { index: selectedIndex, updates: { ...updates, hasBeenEdited: true } },
    });

  const moveOrSwap = () => {
    if (mapped)
      dispatch({
        type: 'SWAP_DRUM_SAMPLES',
        payload: { fromIndex: selectedIndex, toIndex: target },
      });
    else
      dispatch({
        type: 'ASSIGN_DRUM_SAMPLE',
        payload: { sampleIndex: selectedIndex, targetKeyIndex: target },
      });
    onSelect(target, sample);
  };

  const applyZeroCrossing = () => {
    if (!audioBuffer) return;
    const { inPoint, outPoint } = applyZeroCrossingToMarkers(
      audioBuffer,
      trim.inPoint,
      trim.outPoint,
    );
    if (outPoint > inPoint) update({ inPoint, outPoint });
  };

  return (
    <>
      <div className="studio-action-row">
        <button
          type="button"
          className="studio-button-secondary"
          disabled={selectedIndex <= 0 || !mapped}
          onClick={() => onSelect(selectedIndex - 1)}
        >
          Previous pad
        </button>
        <button
          type="button"
          className="studio-button-secondary"
          disabled={selectedIndex >= DRUM_PADS - 1}
          onClick={() => onSelect(selectedIndex + 1)}
        >
          Next pad
        </button>
        <button
          type="button"
          className="studio-button-secondary"
          disabled={!sample?.isLoaded || !audioBuffer}
          onClick={() => onSlice(selectedIndex)}
        >
          Slice this sound
        </button>
      </div>
      {sample?.isLoaded && (
        <>
          <div className="studio-sample-controls">
            <label>
              Play mode
              <select
                value={sample.playmode}
                onChange={(event) =>
                  update({ playmode: event.target.value as DrumSample['playmode'] })
                }
              >
                <option value="oneshot">One shot – play the whole sample</option>
                <option value="group">Mute group – choke when another sample plays</option>
                <option value="loop">Loop – loop at sample end</option>
                <option value="gate">Hold to play (Gate) – play while held</option>
              </select>
            </label>
            <button
              type="button"
              className="studio-button-secondary"
              title={`Playback direction: ${sample.reverse ? 'reverse' : 'forward'}. Select to play ${sample.reverse ? 'forward' : 'in reverse'}.`}
              aria-pressed={sample.reverse}
              onClick={() => update({ reverse: !sample.reverse })}
            >
              {sample.reverse ? 'Reverse' : 'Forward'}
            </button>
            <label>
              Playback start (seconds)
              <DraftNumberInput
                min={0}
                max={Math.min(audioBuffer?.duration ?? 0, trim.outPoint)}
                step="0.00001"
                value={trim.inPoint}
                onValueChange={(value) => setTrimValue({ inPoint: value })}
                onBlur={() => {
                  const inPoint = Math.max(
                    0,
                    Math.min(trimRef.current.inPoint, trimRef.current.outPoint),
                  );
                  setTrimValue({ inPoint });
                  update({ inPoint });
                }}
              />
            </label>
            <label>
              Playback end (seconds)
              <DraftNumberInput
                min={trim.inPoint}
                max={audioBuffer?.duration ?? 0}
                step="0.00001"
                value={trim.outPoint}
                onValueChange={(value) => setTrimValue({ outPoint: value })}
                onBlur={() => {
                  const outPoint = Math.min(
                    audioBuffer?.duration ?? trimRef.current.outPoint,
                    Math.max(trimRef.current.outPoint, trimRef.current.inPoint),
                  );
                  setTrimValue({ outPoint });
                  update({ outPoint });
                }}
              />
            </label>
            {levels.map(({ key, name, min, max, unit }) => (
              <label key={key}>
                {name}{' '}
                <output>
                  {sample[key]}
                  {unit}
                </output>
                <input
                  {...gesture.sliderProps}
                  type="range"
                  aria-label={name}
                  min={min}
                  max={max}
                  step={1}
                  value={sample[key]}
                  onChange={(event) => update({ [key]: Number(event.target.value) })}
                  onPointerUp={gesture.end}
                  onKeyUp={gesture.end}
                  onBlur={gesture.end}
                />
              </label>
            ))}
            {state.drumSettings.autoZeroCrossing && (
              <button
                type="button"
                className="studio-button-secondary"
                disabled={!audioBuffer}
                onClick={applyZeroCrossing}
              >
                Apply zero crossing
              </button>
            )}
          </div>
          <div className="studio-assignment">
            <label>
              Move or swap with pad
              <select value={target} onChange={(event) => setTarget(Number(event.target.value))}>
                {Array.from({ length: DRUM_PADS }, (_, index) => (
                  <option key={index} value={index}>
                    Pad {index + 1}
                  </option>
                ))}
              </select>
            </label>
            <p>
              {target === selectedIndex
                ? 'The selected sound is on this pad now.'
                : occupant?.isLoaded
                  ? `Pad ${target + 1} contains ${occupant.name}. ${mapped ? 'The sounds will swap.' : 'That sound will then be without a pad.'}`
                  : `Pad ${target + 1} is empty. The selected sound will move there.`}
            </p>
            <button
              type="button"
              className="studio-button-secondary"
              disabled={target === selectedIndex}
              onClick={moveOrSwap}
            >
              Move or swap
            </button>
          </div>
        </>
      )}
      {withoutPad.length > 0 && (
        <section className="studio-tray" aria-label="Sounds without a pad">
          <h3>Sounds without a pad · {withoutPad.length}</h3>
          <p>Choose one to hear it or to move it to a pad.</p>
          <ul>
            {withoutPad.map(({ item, index }) => (
              <li key={`${index}-${item.name}`}>
                <button
                  type="button"
                  onClick={() => onSelect(index)}
                  aria-current={index === selectedIndex}
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
