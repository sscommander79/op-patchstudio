import { useRef } from 'react';
import { AUDIO_FILE_ACCEPT } from '../../utils/audioFormats';
import { useAudioImport } from './AudioImportContext';
import type { RecordingStart } from './RecordingModal';

export function JourneyDiagram({ source }: { source: 'one' | 'set' | 'instrument' | 'software' }) {
  const recording = source === 'software' || source === 'instrument';
  return (
    <svg
      className="studio-journey-diagram"
      viewBox="0 0 360 120"
      role="img"
      aria-label={
        source === 'one'
          ? 'One recording mapped across a long keyboard'
          : source === 'set'
            ? 'Different recordings mapped to their original notes'
            : `${source === 'software' ? 'Music software' : 'Your instrument'} receives MIDI notes and returns audio to this app`
      }
    >
      {recording ? (
        <>
          <rect x="8" y="20" width="118" height="80" rx="3" />
          <text x="67" y="65" textAnchor="middle">
            This app
          </text>
          <rect x="233" y="20" width="118" height="80" rx="3" />
          {source === 'instrument' ? (
            <>
              <circle cx="252" cy="39" r="6" />
              <circle cx="275" cy="39" r="6" />
              <circle cx="298" cy="39" r="6" />
              <path d="M245 75h94m-84 0v18m14-18v18m14-18v18m14-18v18m14-18v18m14-18v18" />
            </>
          ) : (
            <>
              <path d="M244 32h95v18h-95zM252 82v-20m12 20v-10m12 10v-26m12 26v-15" />
              <text x="293" y="96" textAnchor="middle">
                Music software
              </text>
            </>
          )}
          <path d="M133 43h90m-8-5 8 5-8 5M223 83h-90m8-5-8 5 8 5" />
          <text x="178" y="32" textAnchor="middle">
            MIDI notes
          </text>
          <text x="178" y="106" textAnchor="middle">
            Audio back
          </text>
        </>
      ) : (
        <>
          {(source === 'one' ? [160] : [38, 160, 282]).map((x) => (
            <g key={x}>
              <rect x={x} y="5" width="40" height="35" rx="2" />
              <path d={`M${x + 7} 23h4l3-9 4 18 4-12 3 3h8M${x + 20} 43v18m-4-4 4 4 4-4`} />
            </g>
          ))}
          <rect x="8" y="66" width="344" height="46" />
          {Array.from({ length: 21 }, (_, i) => (
            <line key={i} x1={8 + i * 16.4} x2={8 + i * 16.4} y1="66" y2="112" />
          ))}
          {[1, 2, 4, 5, 6, 8, 9, 11, 12, 13, 15, 16, 18, 19, 20].map((i) => (
            <rect
              key={i}
              className="studio-journey-black-key"
              x={3 + i * 16.4}
              y="66"
              width="9"
              height="26"
            />
          ))}
          {(source === 'one' ? [10] : [3, 10, 17]).map((i) => (
            <circle className="studio-journey-note" key={i} cx={16 + i * 16.4} cy="103" r="3" />
          ))}
        </>
      )}
    </svg>
  );
}

/** Where the sounds of an instrument come from. Each source goes straight on. */
export function InstrumentJourney({
  filled,
  onRecord,
  onOpenEditor,
}: {
  /** The instrument has recordings already. */
  filled: boolean;
  onRecord: (start: Exclude<RecordingStart, 'kit'>) => void;
  onOpenEditor: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const importer = useAudioImport();
  const sources = [
    ['Audio files', 'set', 'One recording, or one for each note', () => input.current?.click()],
    [
      'Record an instrument',
      'instrument',
      'From a synth or music software, note by note',
      () => onRecord('instrument'),
    ],
    ['Record one sound', 'one', 'From a microphone or another input', () => onRecord('one')],
  ] as const;
  return (
    <section className="studio-instrument-journey" aria-labelledby="instrument-source-title">
      <p className="studio-eyebrow">Playable instrument</p>
      <h1 id="instrument-source-title">Where will your sound come from?</h1>
      <p className="studio-shell-lead">Choose one. You can add more later.</p>
      <div className="studio-source-grid">
        {sources.map(([name, diagram, hint, open]) => (
          <button key={name} type="button" className="studio-source-card" onClick={open}>
            <strong>{name}</strong>
            <JourneyDiagram source={diagram} />
            <span>
              {hint}
              {'\u00a0'}→
            </span>
          </button>
        ))}
      </div>
      <button type="button" className="studio-back-link" onClick={onOpenEditor}>
        {filled ? 'Back to the instrument' : 'Open the empty instrument'} →
      </button>
      <input
        ref={input}
        hidden
        aria-label="Instrument audio files"
        type="file"
        accept={AUDIO_FILE_ACCEPT}
        multiple
        onChange={(event) => {
          if (event.target.files?.length && importer) {
            importer.beginFiles(event.target.files, { instrument: 'multisample' });
            onOpenEditor();
          }
          event.target.value = '';
        }}
      />
    </section>
  );
}
