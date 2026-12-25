import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useAppContext } from '../../context/AppContext';
import { usePatchGeneration } from '../../hooks/usePatchGeneration';
import { AUDIO_CONSTANTS } from '../../utils/constants';
import { buildDeviceExportPreflight, friendlySize } from '../../utils/deviceExportPreflight';
import { indexedDB } from '../../utils/indexedDB';
import { freePresetName, ownFolderStem } from '../../utils/presetNames';
import { AccessibleDialog } from './AccessibleDialog';
import { AdvancedSection } from './AdvancedSection';
import { CopyToOpxy } from './CopyToOpxy';
import { FitToSize } from './FitToSize';

interface ExportPreflightProps {
  instrument: 'drum' | 'multisample';
  onClose: () => void;
  returnFocus?: HTMLElement | null;
}

const PLAIN_NAME = { drum: 'Drum kit', multisample: 'Instrument' };

/** The name for a project without one: the first that no preset in the Library has. */
async function suggestName(instrument: 'drum' | 'multisample'): Promise<string> {
  const plain = PLAIN_NAME[instrument];
  try {
    const saved = await indexedDB.getPresetSummaries();
    return freePresetName(
      plain,
      saved.flatMap(({ name }) => (typeof name === 'string' ? [name] : [])),
    );
  } catch {
    // A Library that cannot be read must not stop a download.
    return plain;
  }
}

export function ExportPreflight({ instrument, onClose, returnFocus }: ExportPreflightProps) {
  const { state, dispatch } = useAppContext();
  const { generateDrumPatchFile, generateMultisamplePatchFile } = usePatchGeneration();
  const [includeUnassigned, setIncludeUnassigned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<{ filename: string; outdated: boolean } | null>(
    null,
  );
  const drum = instrument === 'drum';
  const settings = drum ? state.drumSettings : state.multisampleSettings;
  const projectName = settings.presetName;
  /** What was typed here. The project gets it with the download, and closing forgets it. */
  const [draft, setDraft] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState(PLAIN_NAME[instrument]);
  useEffect(() => {
    let open = true;
    void suggestName(instrument).then((free) => {
      if (open) setSuggestion(free);
    });
    return () => {
      open = false;
    };
  }, [instrument]);
  const name = draft ?? (projectName.trim() ? projectName : suggestion);
  const plan = useMemo(
    () => buildDeviceExportPreflight(state, instrument, includeUnassigned, name),
    [state, instrument, includeUnassigned, name],
  );
  const samples = drum ? state.drumSamples : state.multisampleFiles;
  const current = useRef({ samples, settings });
  current.current = { samples, settings };
  useEffect(() => setDownloaded(null), [instrument, samples, settings, includeUnassigned, draft]);

  const overLimit = plan.estimatedBytes > AUDIO_CONSTANTS.PATCH_SIZE_LIMIT;
  // It stays in view once it was needed: its result would go with it when the plan is applied.
  const [fitInView, setFitInView] = useState(overLimit);
  if (overLimit && !fitInView) setFitInView(true);
  const fitToSize = (
    <FitToSize
      instrument={instrument}
      includeUnassigned={includeUnassigned}
      disabled={plan.includedCount === 0}
    />
  );
  const changed = [
    settings.audioFormat !== 'wav',
    settings.renameFiles,
    settings.renameFiles && settings.filenameSeparator !== ' ',
    includeUnassigned,
  ].filter(Boolean).length;

  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDownloaded(null);
    // Finished before the files are made, so that this change does not take back their message.
    flushSync(() => {
      setDraft(null);
      if (plan.name !== projectName.trim())
        dispatch({
          type: drum ? 'SET_DRUM_PRESET_NAME' : 'SET_MULTISAMPLE_PRESET_NAME',
          payload: plan.name,
        });
    });
    // With the name of this download, which is no change.
    const start = current.current;
    const result = drum
      ? await generateDrumPatchFile(plan.name, { includeUnassigned })
      : await generateMultisamplePatchFile(plan.name);
    setBusy(false);
    if (result.ok)
      setDownloaded({
        filename: result.filename,
        outdated:
          start.samples !== current.current.samples || start.settings !== current.current.settings,
      });
    else setError(result.error);
  };

  const folderName = downloaded?.filename.replace(/\.preset\.zip$/i, '') ?? '';

  return (
    <AccessibleDialog
      className="studio-dialog studio-export"
      labelledBy="device-export-title"
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <div className="studio-dialog-heading">
        <h2 id="device-export-title">Download for OP-XY</h2>
        <button
          type="button"
          className="studio-icon-button"
          onClick={onClose}
          aria-label="Close"
          title="Close"
        >
          ×
        </button>
      </div>
      {/* What the files are made from stays as it is until they are there. */}
      <fieldset disabled={busy}>
        <label className="studio-name-field" htmlFor="export-instrument-name">
          <span>Name</span>
          <input
            id="export-instrument-name"
            data-initial-focus={!projectName.trim() ? 'true' : undefined}
            value={name}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <p>
          <strong>
            {plan.includedCount} {plan.includedCount === 1 ? 'sound' : 'sounds'}
            {plan.includedCount > 0 && `, about ${friendlySize(plan.estimatedBytes)}`}
          </strong>
        </p>
        <p>You get a ZIP file. Then you see how to copy it to the OP-XY.</p>
        {plan.errors.length > 0 && (
          <div role="alert" className="studio-message studio-message-error">
            <strong>Fix before download</strong>
            <ul>
              {plan.errors.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}
        {plan.warnings.length > 0 && (
          <div className="studio-message studio-message-warning">
            <strong>Good to know</strong>
            <ul>
              {plan.warnings.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}
        {fitInView && (
          <div className="studio-message studio-message-warning">
            {overLimit && (
              <p>
                <strong>Too large for the OP-XY.</strong> A preset can have{' '}
                {friendlySize(AUDIO_CONSTANTS.PATCH_SIZE_LIMIT)}.
              </p>
            )}
            {fitToSize}
          </div>
        )}
        <AdvancedSection changed={changed}>
          <div className="studio-export-settings-grid">
            <label>
              Audio format
              <select
                value={settings.audioFormat}
                onChange={(event) =>
                  dispatch({
                    type: drum ? 'SET_DRUM_AUDIO_FORMAT' : 'SET_MULTISAMPLE_AUDIO_FORMAT',
                    payload: event.target.value as 'wav' | 'aiff',
                  })
                }
              >
                <option value="wav">WAV</option>
                <option value="aiff">AIFF</option>
              </select>
            </label>
            <label className="studio-check-row">
              <input
                type="checkbox"
                checked={settings.renameFiles}
                onChange={(event) =>
                  dispatch({
                    type: drum ? 'SET_DRUM_RENAME_FILES' : 'SET_MULTISAMPLE_RENAME_FILES',
                    payload: event.target.checked,
                  })
                }
              />
              Rename the sound files after the preset
            </label>
            {settings.renameFiles && (
              <label>
                Between the words of a file name
                <select
                  value={settings.filenameSeparator}
                  onChange={(event) =>
                    dispatch({
                      type: drum
                        ? 'SET_DRUM_FILENAME_SEPARATOR'
                        : 'SET_MULTISAMPLE_FILENAME_SEPARATOR',
                      payload: event.target.value as ' ' | '-',
                    })
                  }
                >
                  <option value=" ">Space</option>
                  <option value="-">Hyphen</option>
                </select>
              </label>
            )}
            {plan.unassignedCount > 0 && (
              <label className="studio-check-row">
                <input
                  type="checkbox"
                  checked={includeUnassigned}
                  onChange={(event) => setIncludeUnassigned(event.target.checked)}
                />
                Include {plan.unassignedCount} {plan.unassignedCount === 1 ? 'sound' : 'sounds'}{' '}
                without a pad
              </label>
            )}
          </div>
          <p>
            Sound files: {plan.formatSummary}. {plan.sizeBasis}
          </p>
          {!fitInView && fitToSize}
        </AdvancedSection>
      </fieldset>
      {error && (
        <div role="alert" className="studio-message studio-message-error">
          The preset could not be made: {error}
        </div>
      )}
      {downloaded && (
        <>
          <div
            role="status"
            aria-label="Preset download status"
            className={`studio-message studio-message-${downloaded.outdated ? 'warning' : 'success'}`}
          >
            The browser was asked to save {downloaded.filename}.{' '}
            {downloaded.outdated
              ? 'The project changed meanwhile, and the ZIP file holds what was there before. Download again.'
              : 'Look in your downloads folder. Nothing is on the OP-XY yet.'}
          </div>
          {!downloaded.outdated && (
            <section aria-labelledby="device-export-copy-title">
              <h3 id="device-export-copy-title">Copy to OP-XY</h3>
              {/* An old name can be one that no folder has. */}
              <CopyToOpxy
                folder={
                  ownFolderStem(folderName) === folderName ? `${folderName}.preset` : undefined
                }
              />
            </section>
          )}
        </>
      )}
      <div className="studio-dialog-actions">
        {/* It waits without being disabled, so that it keeps the focus. */}
        <button
          type="button"
          className="studio-button-primary"
          disabled={plan.errors.length > 0}
          aria-disabled={busy || plan.errors.length > 0}
          onClick={() => void download()}
        >
          {busy ? 'Creating…' : 'Download for OP-XY'}
        </button>
      </div>
    </AccessibleDialog>
  );
}
