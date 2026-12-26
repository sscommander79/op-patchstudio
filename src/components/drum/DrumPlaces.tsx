import { useState, type ReactNode } from 'react';
import { useAppContext } from '../../context/AppContext';
import { DRUM_PADS } from '../../utils/drumLayout';
import { exportedPad, moveBlockedText } from '../../utils/drumPlaces';

/** Gives the chosen sound another pad. */
export function DrumMove({
  selectedIndex,
  onMoved,
}: {
  selectedIndex: number;
  onMoved: (index: number) => void;
}) {
  const { state, dispatch } = useAppContext();
  const [target, setTarget] = useState(0);
  const { drumSamples } = state,
    sample = drumSamples[selectedIndex],
    occupant = drumSamples[target];
  if (!sample?.isLoaded) return null;
  // By its place, as everything here shows and plays it.
  const mapped = selectedIndex < DRUM_PADS,
    exported = exportedPad(sample, selectedIndex),
    here = target === selectedIndex,
    blocked = () => moveBlockedText(drumSamples, selectedIndex, target),
    why = blocked();

  const moveOrSwap = () => {
    if (blocked()) return;
    dispatch(
      mapped
        ? { type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: selectedIndex, toIndex: target } }
        : {
            type: 'ASSIGN_DRUM_SAMPLE',
            payload: { sampleIndex: selectedIndex, targetKeyIndex: target },
          },
    );
    onMoved(target);
  };

  return (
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
        {why ??
          (here
            ? exported === target
              ? 'The selected sound is on this pad now.'
              : `The selected sound is shown on this pad, but exported ${exported === undefined ? 'without a pad' : `to pad ${exported + 1}`}. It will then go to this pad.`
            : occupant?.isLoaded
              ? `Pad ${target + 1} contains ${occupant.name}. ${mapped ? 'The sounds will swap.' : 'That sound will then be without a pad.'}`
              : `Pad ${target + 1} is empty. The selected sound will move there.`)}
      </p>
      <button
        type="button"
        className="studio-button-secondary"
        disabled={Boolean(why) || (here && exported === target)}
        onClick={moveOrSwap}
      >
        Move or swap
      </button>
    </div>
  );
}

/** The sounds that no pad plays yet. In the table the chosen one is moved from here, given as children. */
export function WaitingSounds({
  selectedIndex,
  canListen = true,
  onSelect,
  children,
}: {
  selectedIndex: number;
  /** Whether the panel with Listen is in view. */
  canListen?: boolean;
  onSelect: (index: number) => void;
  children?: ReactNode;
}) {
  const { drumSamples } = useAppContext().state;
  const waiting = drumSamples
    .map((item, index) => ({ item, index }))
    .filter(({ item, index }) => item?.isLoaded && index >= DRUM_PADS);
  if (!waiting.length) return null;
  return (
    <section className="studio-tray" aria-label="Sounds without a pad">
      <h3>Sounds without a pad · {waiting.length}</h3>
      <p>Choose one {canListen && 'to hear it or '}to move it to a pad.</p>
      <ul>
        {waiting.map(({ item, index }) => (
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
      {children}
    </section>
  );
}
