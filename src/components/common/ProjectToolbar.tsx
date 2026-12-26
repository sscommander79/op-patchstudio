import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppContext, useProjectHistory } from '../../context/AppContext';
import {
  saveDrumSettingsAsDefault,
  saveMultisampleSettingsAsDefault,
} from '../../utils/defaultSettings';
import { savePresetToLibrary, suggestPresetName } from '../../utils/libraryUtils';
import { projectIdentity } from '../../utils/projectHistory';
import { createProjectSnapshot } from '../../utils/projectSerialization';
import {
  exportProjectArchive,
  importProjectArchive,
  projectArchiveFilename,
} from '../../utils/projectArchive';
import {
  captureProjectEditIdentity,
  projectEditIdentityMatches,
} from '../../utils/projectEditIdentity';
import { AccessibleDialog } from './AccessibleDialog';
import { ExportPreflight } from './ExportPreflight';
import { UndoLossWarning } from './UndoLossWarning';
import { getCompactSaveStatus, type SaveStatusLabel } from './toolbarSaveStatus';

const PROJECT_CHANGED =
  'The project changed while this backup was opening. Choose Open project and try again';
const couldNotOpen = (reason: string) =>
  `Could not open project: ${reason}. Your current project was kept.`;

interface ProjectToolbarProps {
  onRetrySave?: () => void | Promise<void>;
  /** Only the backup file of the project, for the page about copying. */
  filesOnly?: boolean;
}

export function ProjectToolbar({ onRetrySave, filesOnly = false }: ProjectToolbarProps) {
  const { state, dispatch } = useAppContext();
  const { canUndo, canRedo, historyLimited } = useProjectHistory();
  const backupInput = useRef<HTMLInputElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const projectMenu = useRef<HTMLDetailsElement>(null);
  const currentState = useRef(state);
  const openOperation = useRef(0);
  const mounted = useRef(true);
  const [busy, setBusy] = useState<'download' | 'open' | 'library' | null>(null);
  const [message, setMessage] = useState<{ kind: 'status' | 'error'; text: string } | null>(null);
  const instrument = state.currentTab === 'multisample' ? 'multisample' : 'drum';
  const settings = instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
  currentState.current = state;
  // The download window belongs to the project and the instrument that it was opened for.
  const project = `${instrument} ${state.projectGeneration ?? 0}`;
  const [preflightFor, setPreflightFor] = useState<string | null>(null);
  if (preflightFor !== null && preflightFor !== project) setPreflightFor(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      openOperation.current += 1;
    };
  }, []);

  /** The backup offered to the project and not yet settled, also while its question is open. */
  const [offer, setOffer] = useState<{
    operationId: string;
    fileName: string;
    projectGeneration?: number;
  } | null>(null);
  const isAsked = !!state.undoQuestions?.some(
    ({ operationId }) => operationId === offer?.operationId,
  );
  // There is one receipt for all guarded edits, so another one can have taken its place.
  const isOpened =
    state.guardedEditResult?.operationId === offer?.operationId
      ? state.guardedEditResult?.status === 'applied'
      : state.projectGeneration !== offer?.projectGeneration;
  useEffect(() => {
    if (!offer || isAsked) return;
    setOffer(null);
    setMessage(
      isOpened
        ? { kind: 'status', text: `Opened project backup ${offer.fileName}` }
        : { kind: 'error', text: couldNotOpen(PROJECT_CHANGED) },
    );
  }, [offer, isAsked, isOpened]);
  const openOffer = useRef(offer);
  openOffer.current = offer;
  // Leaving the page takes the question away without an answer.
  useEffect(
    () => () => {
      if (!openOffer.current) return;
      dispatch({
        type: 'WITHDRAW_UNDO_QUESTION',
        payload: {
          operationId: openOffer.current.operationId,
          notice: {
            id: `open-stopped-${crypto.randomUUID()}`,
            type: 'info',
            title: 'project not opened',
            message: 'Your current project was kept.',
          },
        },
      });
    },
    [dispatch],
  );
  const keepProject = () => {
    if (!offer) return;
    dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId: offer.operationId } });
    setOffer(null);
    setMessage({
      kind: 'status',
      text: `${offer.fileName} was not opened. Your current project was kept.`,
    });
  };

  const downloadProject = async () => {
    const snapshot = createProjectSnapshot(state);
    const filename = projectArchiveFilename(state);
    setBusy('download');
    setMessage(null);
    try {
      const archive = await exportProjectArchive(snapshot);
      const url = URL.createObjectURL(archive);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setMessage({
        kind: 'status',
        text: `Project backup download requested: ${filename}. Check your downloads to keep the file.`,
      });
    } catch (error) {
      setMessage({
        kind: 'error',
        text: `Could not download project: ${error instanceof Error ? error.message : 'unknown error'}`,
      });
    } finally {
      setBusy(null);
    }
  };

  const openProject = async (file: File | undefined) => {
    if (!file) return;
    const operation = ++openOperation.current;
    const expectedProject = captureProjectEditIdentity(currentState.current);
    setBusy('open');
    setMessage(null);
    try {
      const project = await importProjectArchive(file);
      if (!mounted.current || operation !== openOperation.current) return;
      if (!projectEditIdentityMatches(expectedProject, currentState.current)) {
        throw new Error(PROJECT_CHANGED);
      }
      // The project answers: opened, or a question first when Undo cannot keep what is open now.
      const operationId = crypto.randomUUID();
      if (openOffer.current)
        dispatch({
          type: 'WITHDRAW_UNDO_QUESTION',
          payload: { operationId: openOffer.current.operationId },
        });
      setOffer({
        operationId,
        fileName: file.name,
        projectGeneration: currentState.current.projectGeneration,
      });
      dispatch({
        type: 'COMMIT_GUARDED_EDIT',
        payload: {
          operationId,
          expected: projectIdentity(currentState.current),
          edits: [{ type: 'IMPORT_PROJECT', payload: project }],
        },
      });
    } catch (error) {
      if (!mounted.current || operation !== openOperation.current) return;
      setMessage({
        kind: 'error',
        text: couldNotOpen(error instanceof Error ? error.message : 'unknown error'),
      });
    } finally {
      if (mounted.current && operation === openOperation.current) {
        setBusy(null);
        if (backupInput.current) backupInput.current.value = '';
      }
    }
  };

  const saveLibrary = useCallback(async () => {
    setBusy('library');
    setMessage(null);
    const drum = instrument === 'drum',
      given = settings.presetName.trim() ? undefined : await suggestPresetName(instrument),
      presetName = given ?? settings.presetName;
    const result = await savePresetToLibrary(
      given === undefined
        ? state
        : {
            ...state,
            drumSettings: { ...state.drumSettings, ...(drum && { presetName }) },
            multisampleSettings: { ...state.multisampleSettings, ...(!drum && { presetName }) },
          },
      presetName,
      instrument,
    );
    setBusy(null);
    // The project gets the name, as with a download, unless it is another one or has a name by now.
    const now = currentState.current;
    if (
      given !== undefined &&
      result.success &&
      now.projectGeneration === state.projectGeneration &&
      !(drum ? now.drumSettings : now.multisampleSettings).presetName.trim()
    )
      dispatch({
        type: drum ? 'SET_DRUM_PRESET_NAME' : 'SET_MULTISAMPLE_PRESET_NAME',
        payload: presetName,
      });
    setMessage(
      result.success
        ? {
            kind: 'status',
            text: `Saved ${drum ? 'drum kit' : 'playable instrument'} “${presetName}” to the library in this browser.`,
          }
        : { kind: 'error', text: result.error ?? 'Could not save to the library.' },
    );
  }, [dispatch, instrument, settings.presetName, state]);

  // The sources of a drum kit open a backup with the same field.
  useEffect(() => {
    const open = () => {
      if (busy === null) backupInput.current?.click();
    };
    window.addEventListener('opstudio-open-project', open);
    return () => window.removeEventListener('opstudio-open-project', open);
  });

  const saveDefault = () => {
    const result =
      instrument === 'drum'
        ? saveDrumSettingsAsDefault(state.drumSettings, state.importedDrumPreset)
        : saveMultisampleSettingsAsDefault(
            state.multisampleSettings,
            state.importedMultisamplePreset,
          );
    setMessage(
      result.success
        ? { kind: 'status', text: `Saved current ${instrument} settings as the default.` }
        : { kind: 'error', text: result.error ?? `Could not save ${instrument} defaults.` },
    );
  };

  const saveStatus: SaveStatusLabel =
    state.sessionSaveStatus === 'checking'
      ? 'Checking saved work…'
      : state.sessionSaveStatus === 'saving'
        ? 'Saving…'
        : state.sessionSaveStatus === 'saved'
          ? 'Saved in this browser'
          : state.sessionSaveStatus === 'error'
            ? 'Save failed · Retry'
            : canUndo || canRedo
              ? 'Unsaved changes'
              : 'Ready to edit';
  const revisionConflict =
    state.sessionSaveStatus === 'error' && state.sessionSaveError?.includes('another tab');

  const fileButton = filesOnly ? 'studio-button-secondary' : undefined;
  const fileActions = (
    <>
      <button
        type="button"
        className={fileButton}
        disabled={busy !== null}
        onClick={() => void downloadProject()}
      >
        Back up project
      </button>
      <button
        ref={openButton}
        type="button"
        className={fileButton}
        disabled={busy !== null}
        onClick={() => backupInput.current?.click()}
      >
        Open project
      </button>
    </>
  );
  const fileInput = (
    <input
      ref={backupInput}
      aria-label="Project backup file"
      hidden
      type="file"
      accept=".opstudio,application/vnd.op-patchstudio.project+zip,application/zip"
      onChange={(event) => void openProject(event.target.files?.[0])}
    />
  );
  const feedback = message && (
    <div role={message.kind === 'error' ? 'alert' : 'status'} aria-live="polite">
      {message.text}
    </div>
  );

  const openQuestion = offer && isAsked && (
    <AccessibleDialog
      labelledBy="open-project-title"
      onClose={keepProject}
      // In the bar the button is in the project menu, which has closed.
      returnFocus={filesOnly ? openButton.current : projectMenu.current?.querySelector('summary')}
    >
      <h2 id="open-project-title">Open project</h2>
      <p>{offer.fileName} takes the place of the project that is open now.</p>
      <UndoLossWarning
        backLabel="Keep the current project"
        onBack={keepProject}
        onConfirm={() =>
          dispatch({ type: 'APPLY_WITHOUT_UNDO', payload: { operationId: offer.operationId } })
        }
      />
    </AccessibleDialog>
  );
  const saveTrouble = state.sessionSaveStatus === 'error' && (
    <div className="studio-save-feedback">
      {state.sessionSaveError && (
        <div className="studio-save-error" role="alert">
          {state.sessionSaveError}
        </div>
      )}
      {!revisionConflict && (
        <button
          type="button"
          className="studio-button-secondary"
          onClick={() => void onRetrySave?.()}
        >
          Retry save
        </button>
      )}
    </div>
  );
  const undoLimit = historyLimited && (
    <div role="status">Earlier undo steps were discarded to keep memory use bounded.</div>
  );

  if (filesOnly)
    return (
      <div data-project-busy={busy !== null ? 'true' : undefined}>
        <div className="studio-action-row">{fileActions}</div>
        {fileInput}
        {saveTrouble}
        {undoLimit}
        {feedback}
        {openQuestion}
      </div>
    );

  return (
    <section
      data-project-busy={busy !== null ? 'true' : undefined}
      aria-label="Instrument project controls"
      className="studio-toolbar"
    >
      <div className="studio-toolbar-main">
        <label className="studio-name-field" htmlFor="instrument-name">
          <span>Instrument name</span>
          <input
            id="instrument-name"
            value={settings.presetName}
            onChange={(event) =>
              dispatch(
                instrument === 'drum'
                  ? { type: 'SET_DRUM_PRESET_NAME', payload: event.target.value }
                  : { type: 'SET_MULTISAMPLE_PRESET_NAME', payload: event.target.value },
              )
            }
          />
        </label>
        <div
          className="studio-save-state"
          role="status"
          title={
            state.sessionSaveStatus === 'error' ? (state.sessionSaveError ?? saveStatus) : undefined
          }
        >
          <span className="studio-save-state-full">{saveStatus}</span>
          {/* CSS-generated short text keeps DOM/live-region text identical at every width. */}
          <span
            className="studio-save-state-short"
            aria-hidden="true"
            data-label={getCompactSaveStatus(saveStatus)}
          />
        </div>
        <div className="studio-toolbar-actions">
          <button
            type="button"
            className="studio-button-secondary"
            disabled={!canUndo || busy !== null}
            onClick={() => dispatch({ type: 'UNDO' })}
            title="Undo (Ctrl/Cmd+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className="studio-button-secondary"
            disabled={!canRedo || busy !== null}
            onClick={() => dispatch({ type: 'REDO' })}
            title="Redo (Shift+Ctrl/Cmd+Z)"
          >
            Redo
          </button>
          <details ref={projectMenu} className="studio-project-menu">
            <summary>Project</summary>
            <div
              className="studio-project-menu-popover"
              onClick={(event) => {
                if (event.target instanceof HTMLButtonElement && projectMenu.current)
                  projectMenu.current.open = false;
              }}
            >
              <p className="studio-project-menu-note">
                A project backup keeps editable audio and settings. An OP-XY preset is a separate
                file for your device.
              </p>
              {fileActions}
              <button type="button" onClick={saveDefault}>
                Use these settings for new instruments
              </button>
            </div>
          </details>
          {fileInput}
          <button
            type="button"
            className="studio-button-secondary"
            disabled={busy !== null}
            onClick={() => void saveLibrary()}
            title="Save to the Library in this browser"
          >
            Save
          </button>
          <button
            ref={exportButton}
            type="button"
            className="studio-button-primary"
            onClick={() => setPreflightFor(project)}
          >
            Download for OP-XY
          </button>
        </div>
        {saveTrouble}
      </div>
      {undoLimit}
      {feedback}
      {openQuestion}
      {preflightFor === project && (
        <ExportPreflight
          instrument={instrument}
          onClose={() => setPreflightFor(null)}
          returnFocus={exportButton.current}
        />
      )}
    </section>
  );
}
