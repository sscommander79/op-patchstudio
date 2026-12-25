import { createContext, useContext } from 'react';
import type { MultisampleFile } from '../../context/AppContext';
import type { ExpectedAssetIdentity } from '../../utils/recordingApplication';

export interface AudioImportIntent {
  instrument: 'drum' | 'multisample';
  /**
   * The pads that the person chose: one place for each file, as on a keyboard row. Files beyond the
   * last place are asked about. One pad is not a row; what comes with its file goes to free pads.
   */
  drumPads?: number[];
  drumReplacement?: ExpectedAssetIdentity;
  drumPadReplacement?: { padIndex: number; expected: ExpectedAssetIdentity };
  multisampleRoot?: number;
  /** An excluded zone that a single file replaces. It holds no key, so its key cannot name it. */
  multisampleZone?: MultisampleFile;
}

export interface AudioImportController {
  beginFiles: (files: ArrayLike<File>, intent: AudioImportIntent) => void;
  beginDrop: (transfer: DataTransfer, intent: AudioImportIntent) => void;
}

export const AudioImportContext = createContext<AudioImportController | null>(null);

/** Whether files for a kit are always shown before they are added, and how to change that. */
export const LookAtFilesContext = createContext<[boolean, (look: boolean) => void]>([
  false,
  () => {},
]);

export function useAudioImport() {
  return useContext(AudioImportContext);
}
