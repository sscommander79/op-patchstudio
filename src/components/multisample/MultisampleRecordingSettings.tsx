import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppContext, type MultisampleFile } from '../../context/AppContext';
import type { RecordingPreview } from '../../hooks/useRecordingPreview';
import { framesToSeconds, normalizeSecondRanges } from '../../utils/loopEditing';
import { suggestSampleMarkers, type SampleSuggestions } from '../../utils/sampleSuggestions';
import { markerError, markerLabels, type Marker, type Markers } from './multisampleHelp';
import { useMultisampleRootChoice } from './useMultisampleRootChoice';

const markersOf = ({ inPoint, outPoint, loopStart, loopEnd }: MultisampleFile): Markers => ({
  inPoint,
  outPoint,
  loopStart,
  loopEnd,
});

interface Props {
  selectedIndex: number;
  sample: MultisampleFile;
  preview: RecordingPreview;
  onRecord: (index: number) => void;
  onClear: (index: number) => void;
}

/** What can be set for the chosen recording and is not needed for a first good sound. */
export function MultisampleRecordingSettings({
  selectedIndex,
  sample,
  preview,
  onRecord,
  onClear,
}: Props) {
  const { state, dispatch } = useAppContext();
  const { loopEnabled } = state.multisampleSettings;
  const rootChoice = useMultisampleRootChoice();
  const [draft, setDraft] = useState(() => markersOf(sample));
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<Marker | null>(null);
  const changed = useRef(false);
  const [suggestion, setSuggestion] = useState<SampleSuggestions | null>(null);
  const { stopSuggestion } = preview;
  const discard = useCallback(() => {
    stopSuggestion();
    setSuggestion(null);
  }, [stopSuggestion]);
  useEffect(() => {
    setDraft(markersOf(sample));
    setProblem(null);
    // It was made for the recording as it was.
    discard();
  }, [sample, discard]);

  const { audioBuffer } = sample,
    duration = audioBuffer?.duration ?? 0;
  const update = (updates: Partial<MultisampleFile>) =>
    dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: selectedIndex, updates } });
  /** The nearest frames that these points can have. */
  const normalized = (markers: Markers) =>
    normalizeSecondRanges(
      audioBuffer!.length,
      audioBuffer!.sampleRate,
      { start: markers.inPoint, end: markers.outPoint },
      { start: markers.loopStart, end: markers.loopEnd },
    );
  const seconds = (frame: number) => framesToSeconds(frame, audioBuffer!.sampleRate);

  const commit = (key: Marker) => {
    if (!audioBuffer) return;
    const wrong =
      markerError(key, draft, duration) ??
      (Object.values(draft).every((value) => value >= 0 && value <= duration)
        ? null
        : 'Start and end must be within the recording.');
    if (wrong) {
      setDraft(markersOf(sample));
      setProblem(`${wrong} Previous value restored.`);
      return;
    }
    const { sample: range, loop } = normalized(draft);
    update({
      inPoint: seconds(range.start),
      outPoint: seconds(range.end),
      loopStart: seconds(loop.start),
      loopEnd: seconds(loop.end),
    });
  };

  const suggested = (kind: 'trim' | 'loop') => {
    const range = suggestion?.[kind];
    if (!range) return null;
    const start = seconds(range.start),
      end = seconds(range.end);
    return normalized({
      ...markersOf(sample),
      ...(kind === 'trim' ? { inPoint: start, outPoint: end } : { loopStart: start, loopEnd: end }),
    });
  };
  const analyze = () => {
    if (!audioBuffer) return;
    preview.stop();
    const { sample: range } = normalized(markersOf(sample));
    setSuggestion(suggestSampleMarkers(audioBuffer, range));
  };
  const apply = (kind: 'trim' | 'loop', turnLoopingOn = false) => {
    const bounds = suggested(kind);
    if (!bounds) return;
    preview.stop();
    const loop = { loopStart: seconds(bounds.loop.start), loopEnd: seconds(bounds.loop.end) },
      updates =
        kind === 'loop'
          ? loop
          : {
              inPoint: seconds(bounds.sample.start),
              outPoint: seconds(bounds.sample.end),
              ...loop,
            };
    if (turnLoopingOn)
      // One step for Undo.
      dispatch({
        type: 'BATCH_EDIT',
        payload: [
          { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: selectedIndex, updates } },
          { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true },
        ],
      });
    else update(updates);
    setSuggestion(null);
  };

  const field = (key: Marker) => {
    const error = markerError(key, draft, duration);
    return (
      <div key={key} className="studio-field-check">
        <label htmlFor={`sample-${key}`}>
          {markerLabels[key]} <span>seconds</span>
        </label>
        <input
          id={`sample-${key}`}
          aria-label={`${markerLabels[key]} (seconds)`}
          aria-describedby={error ? `sample-${key}-status` : undefined}
          aria-invalid={Boolean(error)}
          type="number"
          min={0}
          max={audioBuffer?.duration}
          step={0.00001}
          value={
            Number.isNaN(draft[key])
              ? ''
              : editing === key
                ? draft[key]
                : Number(draft[key].toFixed(3))
          }
          onFocus={() => {
            setEditing(key);
            changed.current = false;
          }}
          onChange={(event) => {
            changed.current = true;
            setProblem(null);
            const { value } = event.target;
            setDraft((current) => ({ ...current, [key]: value === '' ? NaN : Number(value) }));
          }}
          onBlur={() => {
            setEditing(null);
            if (changed.current) commit(key);
            changed.current = false;
          }}
        />
        <small id={`sample-${key}-status`} className="studio-field-status">
          {error && `Needs fixing · ${error}`}
        </small>
      </div>
    );
  };
  const previewButton = (kind: 'trim' | 'loop') => (
    <button
      type="button"
      className="studio-button-secondary"
      onClick={
        preview.playing === kind
          ? preview.stop
          : () => void preview.play(kind, suggested(kind) ?? undefined)
      }
    >
      {preview.playing === kind ? 'Stop' : `Listen to ${kind}`}
    </button>
  );
  const rangeText = (range: { start: number; end: number }) =>
    `${seconds(range.start).toFixed(3)}–${seconds(range.end).toFixed(3)} s.`;

  return (
    <div className="studio-focus studio-multisample-editor">
      <label className="studio-field-line">
        <input
          type="checkbox"
          checked={sample.included !== false}
          onChange={(event) =>
            event.target.checked
              ? rootChoice.request(selectedIndex, { included: true })
              : update({ included: false })
          }
        />
        Include this recording in the preset
      </label>
      <div className="studio-marker-group">{(['inPoint', 'outPoint'] as const).map(field)}</div>
      {loopEnabled ? (
        <div className="studio-marker-group">{(['loopStart', 'loopEnd'] as const).map(field)}</div>
      ) : (
        <p>Looping is off. The loop points are kept.</p>
      )}
      {problem && (
        <p className="studio-message studio-message-error" role="alert">
          {problem}
        </p>
      )}
      <section aria-label="Suggested start, end and loop" className="studio-suggestion-panel">
        <button
          type="button"
          className="studio-button-secondary"
          onClick={analyze}
          disabled={!audioBuffer}
        >
          Suggest start, end and loop
        </button>
        {suggestion && audioBuffer && (
          <div role="status">
            <p>
              {suggestion.trim ? `Trim: ${rangeText(suggestion.trim)}` : 'No safe trim suggested.'}{' '}
              {suggestion.loop ? `Loop: ${rangeText(suggestion.loop)}` : suggestion.reason}
            </p>
            {suggestion.trim && (
              <>
                {previewButton('trim')}
                <button
                  type="button"
                  className="studio-button-primary"
                  onClick={() => apply('trim')}
                >
                  Apply trim
                </button>
              </>
            )}
            {suggestion.loop && (
              <>
                {previewButton('loop')}
                <button
                  type="button"
                  className="studio-button-primary"
                  onClick={() => apply('loop')}
                >
                  Apply loop
                </button>
                {!loopEnabled && (
                  <button
                    type="button"
                    className="studio-button-secondary"
                    onClick={() => apply('loop', true)}
                  >
                    Apply loop and turn looping on
                  </button>
                )}
              </>
            )}
            <button type="button" className="studio-button-secondary" onClick={discard}>
              Discard
            </button>
            <p>
              Only the points change, never the recording. Undo brings the old points back.
              {suggestion.loop &&
                (loopEnabled
                  ? ' Looping is on for all recordings.'
                  : ' Looping is off, so “Apply loop” only stores the points. Turning it on counts for all recordings.')}
            </p>
          </div>
        )}
      </section>
      <div className="studio-action-row">
        <button
          type="button"
          className="studio-button-secondary"
          onClick={() => onRecord(selectedIndex)}
        >
          Record at this key
        </button>
        <button
          type="button"
          className="studio-button-secondary"
          onClick={() => onClear(selectedIndex)}
        >
          Remove
        </button>
      </div>
    </div>
  );
}
