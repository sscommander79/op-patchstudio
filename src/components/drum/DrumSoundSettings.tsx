import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAppContext, type DrumSample } from '../../context/AppContext';
import { useProjectEditGesture } from '../../hooks/useProjectEditGesture';
import { applyZeroCrossingToMarkers } from '../../utils/audio';
import { DRUM_PADS } from '../../utils/drumLayout';
import { placeOf, sameSound } from '../../utils/drumPlaces';

const levels = [
  { key: 'transpose', name: 'Transpose', min: -48, max: 48, unit: ' semitones' },
  { key: 'gain', name: 'Gain', min: -30, max: 20, unit: ' dB' },
  { key: 'pan', name: 'Pan', min: -100, max: 100, unit: '' },
] as const;

type Time = 'inPoint' | 'outPoint';
/** A number as it was typed, with the sound that it was typed for. */
interface TypedTime {
  text: string;
  sound: DrumSample;
  index: number;
}

/**
 * The start or the end of a sound. A pad is chosen before this field loses the focus, so what was typed
 * is kept with its own sound and stored there, also when another sound is in view by then, or none.
 */
function TimeField({
  time,
  sound,
  index,
  onStore,
}: {
  time: Time;
  sound: DrumSample;
  index: number;
  onStore: (time: Time, typed: TypedTime) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const typed = useRef<TypedTime | null>(null);
  const store = useCallback(() => {
    const done = typed.current;
    typed.current = null;
    setText(null);
    if (done) onStore(time, done);
  }, [time, onStore]);
  useEffect(() => {
    const { current } = typed;
    if (current && (current.index !== index || !sameSound(current.sound, sound))) store();
  }, [index, sound, store]);
  useEffect(() => store, [store]);
  const duration = sound.audioBuffer?.duration ?? sound.outPoint;
  return (
    <label>
      Playback {time === 'inPoint' ? 'start' : 'end'} (seconds)
      <input
        type="number"
        min={time === 'inPoint' ? 0 : sound.inPoint}
        max={time === 'inPoint' ? Math.min(duration, sound.outPoint) : duration}
        step="0.00001"
        value={text ?? String(sound[time])}
        onChange={(event) => {
          typed.current = { text: event.target.value, sound, index };
          setText(event.target.value);
        }}
        onBlur={store}
      />
    </label>
  );
}

/** Everything about the chosen sound that a first good result does not need. */
export function DrumSoundSettings({
  selectedIndex,
  onSelect,
  onSlice,
}: {
  selectedIndex: number;
  onSelect: (index: number) => void;
  onSlice: (index: number) => void;
}) {
  const { state, dispatch } = useAppContext();
  const sample = state.drumSamples[selectedIndex];
  const audioBuffer = sample?.audioBuffer;
  const samplesRef = useRef(state.drumSamples);
  samplesRef.current = state.drumSamples;
  const storeTime = useCallback(
    (time: Time, { text, sound, index }: TypedTime) => {
      const place = placeOf(samplesRef.current, sound, index),
        now = samplesRef.current[place],
        value = Number(text);
      if (!now || !text.trim() || !Number.isFinite(value)) return;
      const duration = now.audioBuffer?.duration ?? now.outPoint,
        [min, max] =
          time === 'inPoint' ? [0, Math.min(duration, now.outPoint)] : [now.inPoint, duration],
        next = Math.max(min, Math.min(max, value));
      if (next !== now[time])
        dispatch({
          type: 'UPDATE_DRUM_SAMPLE',
          payload: { index: place, updates: { [time]: next, hasBeenEdited: true } },
        });
    },
    [dispatch],
  );
  const gesture = useProjectEditGesture(`focus-sample-${selectedIndex}`);
  const { end } = gesture;
  // A slider that is still held when another sound is chosen has done its work: cancelling would undo it.
  useLayoutEffect(() => end, [end]);
  const update = (updates: Partial<DrumSample>) =>
    dispatch({
      type: 'UPDATE_DRUM_SAMPLE',
      payload: { index: selectedIndex, updates: { ...updates, hasBeenEdited: true } },
    });

  const applyZeroCrossing = () => {
    if (!sample || !audioBuffer) return;
    const { inPoint, outPoint } = applyZeroCrossingToMarkers(
      audioBuffer,
      sample.inPoint,
      sample.outPoint,
    );
    if (outPoint > inPoint) update({ inPoint, outPoint });
  };

  return (
    <>
      <div className="studio-action-row">
        <button
          type="button"
          className="studio-button-secondary"
          disabled={selectedIndex <= 0 || selectedIndex >= DRUM_PADS}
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
          {(['inPoint', 'outPoint'] as const).map((time) => (
            <TimeField
              key={time}
              time={time}
              sound={sample}
              index={selectedIndex}
              onStore={storeTime}
            />
          ))}
          {levels.map(({ key, name, min, max, unit }) => (
            // Another sound gets sliders of its own, so a finger that is still down does not move them.
            <label key={`${key}-${selectedIndex}`}>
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
                onPointerUp={end}
                onKeyUp={end}
                onBlur={end}
              />
            </label>
          ))}
          {audioBuffer && (
            <button type="button" className="studio-button-secondary" onClick={applyZeroCrossing}>
              Apply zero crossing
            </button>
          )}
        </div>
      )}
    </>
  );
}
