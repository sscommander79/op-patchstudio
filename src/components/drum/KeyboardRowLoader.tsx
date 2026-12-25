import { useAudioImport } from '../common/AudioImportContext';
import { AUDIO_FILE_ACCEPT } from '../../utils/audioFormats';

const rows = [
  { name: 'Lower row', pads: [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23] },
  { name: 'Upper row', pads: [1, 3, 5, 8, 10, 13, 15, 17, 20, 22] },
];

/** Puts files on the pads of one row of the keyboard, from left to right. */
export function KeyboardRowLoader() {
  const audioImport = useAudioImport();
  return (
    <div className="drum-keyboard-rows">
      {rows.map(({ name, pads }) => (
        // A drop is read by the shared import from these data attributes.
        <label
          key={name}
          data-audio-import="drum"
          data-drum-pads={pads.join()}
          onDragOver={(event) => event.preventDefault()}
        >
          <strong>{name}</strong>
          <span>Up to {pads.length} files, from left to right. Choose them or drop them here.</span>
          <input
            type="file"
            multiple
            aria-label={`choose sounds for the ${name.toLowerCase()}`}
            accept={AUDIO_FILE_ACCEPT}
            onChange={(event) => {
              audioImport?.beginFiles([...(event.target.files ?? [])], {
                instrument: 'drum',
                drumPads: pads,
              });
              event.target.value = '';
            }}
          />
        </label>
      ))}
    </div>
  );
}
