import { useContext } from 'react';
import { LookAtFilesContext } from './LookAtFilesContext';

/** The setting that shows the files for a kit before they are added, also when nothing is in doubt. */
export function LookAtFiles() {
  const [look, setLook] = useContext(LookAtFilesContext);
  return (
    <label className="studio-look-at-files">
      <input type="checkbox" checked={look} onChange={(event) => setLook(event.target.checked)} />{' '}
      Look at files before they are added
    </label>
  );
}
