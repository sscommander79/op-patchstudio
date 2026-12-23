import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { ConfirmationModal } from '../common/ConfirmationModal';
import { AccessibleDialog } from '../common/AccessibleDialog';
import { LibraryTable } from './LibraryTable';
import { LibraryFilters } from './LibraryFilters';
import { LibraryTableContent } from './LibraryTableContent';
import { LibraryPagination } from './LibraryPagination';
import { useAppContext } from '../../context/AppContext';
import { indexedDB, type LibraryCollection, type PresetSummary } from '../../utils/indexedDB';
import { downloadBlob } from '../../utils/patchGeneration';
import type { LibraryPreset } from '../../utils/libraryUtils';
import { deserializeLibraryPreset } from '../../utils/libraryUtils';
import { useLibraryPreview } from './useLibraryPreview';
import { noticeId, useExportQueue, type ExportRun } from './useExportQueue';
import { presetDetail, type Identity, type QueueState, type Target } from './exportQueue';
import {
  buildLibraryBatchArchive,
  libraryPresetFolderNames,
  preflightSavedPreset,
  renderSavedPreset,
} from '../../utils/libraryBatchExport';
import { sanitizeName } from '../../utils/audio';
import {
  captureProjectEditIdentity,
  projectEditIdentityMatches,
} from '../../utils/projectEditIdentity';

/** Allow a visible paint, but keep exports moving when hidden tabs suspend rAF. */
async function waitForExportPaint(): Promise<void> {
  let timeout: ReturnType<typeof setTimeout>;
  await Promise.race([
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }),
    new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, 100);
    }),
  ]).finally(() => clearTimeout(timeout));
}

export function LibraryPage() {
  const { state, dispatch } = useAppContext();
  const [presets, setPresets] = useState<PresetSummary[]>([]);
  const [collections, setCollections] = useState<LibraryCollection[]>([]);
  const [scope, setScope] = useState<'all' | 'favorites' | string>('all');
  const [collectionDialog, setCollectionDialog] = useState<'create' | 'rename' | 'add' | null>(
    null,
  );
  const [collectionName, setCollectionName] = useState('');
  const [collectionTarget, setCollectionTarget] = useState('');
  const [collectionError, setCollectionError] = useState('');
  const [collectionBusy, setCollectionBusy] = useState(false);
  const [deleteCollectionOpen, setDeleteCollectionOpen] = useState(false);
  // One export runs at a time; single downloads requested meanwhile wait in the queue.
  const cancelExportButton = useRef<HTMLButtonElement>(null);
  const exportControls = useRef<HTMLDivElement>(null);
  const libraryHeading = useRef<HTMLHeadingElement>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'drum' | 'multisample'>('all');
  const [filterFavorites, setFilterFavorites] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'date' | 'type' | 'collection'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [selectedPresets, setSelectedPresets] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [presetToDelete, setPresetToDelete] = useState<PresetSummary | null>(null);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 1100);
  const pageSize = isMobile ? 10 : 15;
  const [isLoadConfirmOpen, setIsLoadConfirmOpen] = useState(false);
  const [pendingPresetToLoad, setPendingPresetToLoad] = useState<PresetSummary | null>(null);
  const [editing, setEditing] = useState<{
    id: string;
    name: string;
    description: string;
    tags: string;
  } | null>(null);
  const [editError, setEditError] = useState(''),
    [editBusy, setEditBusy] = useState(false);
  const editReturnFocus = useRef<HTMLElement | null>(null);
  const {
    previewingId,
    message: previewMessage,
    preview,
    stop: stopPreview,
  } = useLibraryPreview(state.currentTab === 'library');
  const latestPresetRequestRef = useRef(0);
  const latestCollectionRequestRef = useRef(0);
  const latestLoadRequestRef = useRef(0);
  const latestPreviewRequestRef = useRef(0);
  const mountedRef = useRef(true);
  const invalidateAsyncRequests = useCallback(() => {
    mountedRef.current = false;
    latestLoadRequestRef.current++;
    latestPreviewRequestRef.current++;
  }, []);
  const hasLoadedPresetsRef = useRef(false);
  /** The card saying the list could not be read, so that another failure replaces it. */
  const unreadableCard = useRef('');
  const activeCollection = useMemo(
    () => collections.find((collection) => collection.id === scope),
    [collections, scope],
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 1100);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    mountedRef.current = true;
    return invalidateAsyncRequests;
  }, [invalidateAsyncRequests]);
  const identity = ({ id, name, type, createdAt }: PresetSummary): Identity => ({
    id,
    name,
    type,
    createdAt,
  });
  /** A focused control that is about to go hands focus to the export group. */
  const keepExportFocus = (previous: QueueState, next: QueueState) => {
    const focused = document.activeElement;
    // The Cancel button goes with its export, whether another takes over or none does.
    const cancelGoes =
      focused === cancelExportButton.current && previous.active?.id !== next.active?.id;
    const rowRemoved = previous.waiting.some(
      (item) =>
        !next.waiting.some((other) => other.id === item.id) &&
        focused?.getAttribute('data-waiting-download') === String(item.id),
    );
    // The export group goes too when nothing is left to say in it, as after a failure.
    const groupStays = next.active || next.reports[next.reports.length - 1]?.line;
    const groupGoes = !groupStays && exportControls.current?.contains(focused);
    // Not onto the next Cancel button: a repeating key would cancel the new export.
    if (cancelGoes || rowRemoved || groupGoes)
      (groupStays ? exportControls : libraryHeading).current?.focus();
  };
  const queue = useExportQueue({
    known: presets,
    beforeChange: keepExportFocus,
    perform: (run) =>
      run.target.kind === 'preset'
        ? downloadPreset(run, run.target.preset)
        : downloadBatch(run, run.target),
  });
  const { present: presentPresets, remove: removeFromQueue } = queue;

  // Ref to track current state for async operations
  const currentStateRef = useRef(state);
  currentStateRef.current = state;
  const stopLibraryPreview = useCallback(
    (announce = true) => {
      latestPreviewRequestRef.current++;
      stopPreview(announce);
    },
    [stopPreview],
  );
  const previewSummary = useCallback(
    async (summary: PresetSummary) => {
      const requestId = ++latestPreviewRequestRef.current;
      let failureMessage = 'Could not read this saved preset. Try previewing again.';
      try {
        const preset = await indexedDB.getPreset(summary.id);
        if (!mountedRef.current || requestId !== latestPreviewRequestRef.current) return;
        if (!preset) {
          failureMessage =
            'This preset is no longer in the library. Refresh the library to update the list.';
          throw new Error('Saved preset no longer exists');
        }
        if (preset.type !== 'drum' && preset.type !== 'multisample') {
          failureMessage = 'This saved preset type cannot be previewed.';
          throw new Error('Unsupported saved preset type');
        }
        await preview(preset as LibraryPreset);
      } catch {
        if (mountedRef.current && requestId === latestPreviewRequestRef.current)
          dispatch({
            type: 'ADD_NOTIFICATION',
            payload: {
              id: noticeId(),
              type: 'error',
              title: 'Preview failed',
              message: failureMessage,
            },
          });
      }
    },
    [dispatch, preview],
  );

  const filteredPresets = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase();
    const members = activeCollection?.presetIds;
    const filtered = presets.filter(
      (preset) =>
        (scope === 'all' ||
          (scope === 'favorites' ? preset.isFavorite : members?.includes(preset.id))) &&
        (!query ||
          preset.name.toLocaleLowerCase().includes(query) ||
          (typeof preset.description === 'string' &&
            preset.description.toLocaleLowerCase().includes(query)) ||
          (Array.isArray(preset.tags) &&
            preset.tags.some(
              (tag) => typeof tag === 'string' && tag.toLocaleLowerCase().includes(query),
            ))) &&
        (filterType === 'all' || preset.type === filterType) &&
        (!filterFavorites || preset.isFavorite),
    );
    filtered.sort((a, b) => {
      const comparison =
        sortBy === 'collection' && members
          ? members.indexOf(a.id) - members.indexOf(b.id)
          : sortBy === 'name'
            ? a.name.localeCompare(b.name)
            : sortBy === 'type'
              ? a.type.localeCompare(b.type)
              : a.updatedAt - b.updatedAt;
      return sortBy === 'collection' ? comparison : sortOrder === 'asc' ? comparison : -comparison;
    });
    return filtered;
  }, [
    presets,
    searchTerm,
    filterType,
    filterFavorites,
    sortBy,
    sortOrder,
    scope,
    activeCollection,
  ]);
  // Bulk actions and counts only ever apply to selected presets the current filters still show.
  const visibleSelection = useMemo(
    () =>
      new Set(
        filteredPresets
          .filter((preset) => selectedPresets.has(preset.id))
          .map((preset) => preset.id),
      ),
    [filteredPresets, selectedPresets],
  );
  // Empty states distinguish "nothing saved", "nothing in this section", and "nothing matches the filters".
  const hasFilters = Boolean(searchTerm.trim()) || filterType !== 'all' || filterFavorites;
  const scopePresetCount = useMemo(
    () =>
      scope === 'all'
        ? presets.length
        : scope === 'favorites'
          ? presets.filter((preset) => preset.isFavorite).length
          : presets.filter((preset) => activeCollection?.presetIds.includes(preset.id)).length,
    [presets, scope, activeCollection],
  );
  const clearFilters = () => {
    setSearchTerm('');
    setFilterType('all');
    setFilterFavorites(false);
    setCurrentPage(1);
  };
  const openWorkspace = (workspace: 'drum' | 'multisample') => {
    stopLibraryPreview(false);
    window.dispatchEvent(new CustomEvent('opstudio-open-workspace', { detail: workspace }));
  };
  const totalPages = Math.max(1, Math.ceil(filteredPresets.length / pageSize));
  const visiblePage = Math.min(currentPage, totalPages);
  const paginatedPresets = filteredPresets.slice(
    (visiblePage - 1) * pageSize,
    visiblePage * pageSize,
  );
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const loadPresets = useCallback(async () => {
    const requestId = ++latestPresetRequestRef.current;
    try {
      if (!hasLoadedPresetsRef.current) setIsLoading(true);
      const allPresets = await indexedDB.getPresetSummaries();
      if (requestId === latestPresetRequestRef.current) {
        const focused = document.activeElement;
        // Rendered at once, to see whether the focused control was in a row that has gone.
        flushSync(() => {
          setPresets(allPresets);
          setLoadError(false);
        });
        if (focused && !focused.isConnected) libraryHeading.current?.focus({ preventScroll: true });
        presentPresets(allPresets);
      }
    } catch (error) {
      if (requestId !== latestPresetRequestRef.current) return;
      console.error('Failed to load presets:', error);
      setLoadError(true);
      // Every return to the page reads again; these cards do not expire on their own.
      if (unreadableCard.current)
        dispatch({ type: 'REMOVE_NOTIFICATION', payload: unreadableCard.current });
      unreadableCard.current = noticeId();
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: unreadableCard.current,
          type: 'error',
          title: 'Library unavailable',
          message: 'Could not load saved presets from this browser. Use Retry loading library.',
        },
      });
    } finally {
      if (requestId === latestPresetRequestRef.current) {
        hasLoadedPresetsRef.current = true;
        setIsLoading(false);
      }
    }
  }, [dispatch, presentPresets]);

  const loadCollections = useCallback(async () => {
    const requestId = ++latestCollectionRequestRef.current;
    try {
      const rows = await indexedDB.getLibraryCollections();
      if (requestId === latestCollectionRequestRef.current) setCollections(rows);
    } catch (error) {
      if (requestId === latestCollectionRequestRef.current) {
        console.error('Failed to load collections', error);
        setCollectionError('Could not load collections.');
      }
    }
  }, []);

  // Load presets from IndexedDB
  useEffect(() => {
    loadPresets();
    loadCollections();
  }, [loadPresets, loadCollections]);

  // Another tab can change the library. It is read again on coming back to this one: once for
  // each absence, although a browser may report both focus and visibility.
  useEffect(() => {
    if (state.currentTab !== 'library') return;
    let away = false;
    const leave = () => {
      away = true;
    };
    const back = () => {
      if (!away || document.visibilityState === 'hidden') return;
      away = false;
      loadPresets();
      loadCollections();
    };
    const visibility = () => (document.visibilityState === 'hidden' ? leave() : back());
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [state.currentTab, loadPresets, loadCollections]);

  // Listen for library refresh events
  useEffect(() => {
    const handleLibraryRefresh = () => {
      if (state.currentTab === 'library') {
        loadPresets();
        loadCollections();
      }
    };

    window.addEventListener('library-refresh', handleLibraryRefresh);
    return () => {
      window.removeEventListener('library-refresh', handleLibraryRefresh);
    };
  }, [state.currentTab, loadPresets, loadCollections]);

  const handleSort = (column: 'name' | 'date' | 'type') => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortOrder(column === 'date' ? 'desc' : 'asc');
    }
  };

  const chooseScope = (next: string) => {
    setScope(next);
    setFilterFavorites(false);
    setSelectedPresets(new Set());
    setCurrentPage(1);
    setSortBy(next === 'all' || next === 'favorites' ? 'date' : 'collection');
    setSortOrder('desc');
  };

  // Helper: is there a session in progress?
  const hasInstrumentToReplace = (type: PresetSummary['type']) =>
    type === 'drum' ? state.drumSamples.some((s) => s.isLoaded) : state.multisampleFiles.length > 0;

  // Wrapped handler for preset loading with confirmation
  const handleLoadPreset = async (preset: PresetSummary) => {
    stopLibraryPreview(false);
    if (hasInstrumentToReplace(preset.type)) {
      setPendingPresetToLoad(preset);
      setIsLoadConfirmOpen(true);
      return;
    }
    await actuallyLoadPreset(preset);
  };

  // The actual preset loading logic (moved from old handleLoadPreset)
  const actuallyLoadPreset = async (summary: PresetSummary) => {
    const requestId = ++latestLoadRequestRef.current;
    const editIdentity = captureProjectEditIdentity(currentStateRef.current);
    try {
      const preset = (await indexedDB.getPreset(summary.id)) as LibraryPreset | null;
      if (!preset) throw new Error('Saved preset no longer exists');
      if (preset.type !== 'drum' && preset.type !== 'multisample')
        throw new Error('Unsupported saved preset type');
      // The current project remains valid while all incoming audio is decoded.
      const project = await deserializeLibraryPreset(preset);
      if (!mountedRef.current || requestId !== latestLoadRequestRef.current) return;
      if (!projectEditIdentityMatches(editIdentity, currentStateRef.current))
        throw new Error('Current project changed while the preset was loading');
      dispatch({ type: 'RESTORE_LIBRARY', payload: { mode: preset.type, project } });
      window.dispatchEvent(new CustomEvent('opstudio-open-workspace', { detail: preset.type }));

      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: noticeId(),
          type: 'success',
          title: 'Preset loaded',
          message: `Loaded "${preset.name}" into the ${preset.type === 'drum' ? 'drum' : 'multisample'} editor.`,
        },
      });
    } catch (error) {
      console.error('Failed to load preset:', error);
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: noticeId(),
          type: 'error',
          title: 'Load failed',
          message: 'Could not load this preset. Your current project is unchanged.',
        },
      });
    }
  };

  const downloadPreset = async (run: ExportRun, summary: Identity) => {
    let read = false;
    let missing = false;
    // What the export is called: as requested until the saved preset has been read.
    let target: Target = { kind: 'preset', preset: summary };
    try {
      const preset = (await indexedDB.getPreset(summary.id)) as LibraryPreset | null;
      read = true;
      if (!preset) {
        missing = true;
        // Takes its row, and anything else deleted elsewhere, off the list.
        void loadPresets();
        throw new Error('Saved preset no longer exists');
      }
      run.check();
      // It may have been renamed since it was listed.
      const supported = preset.type === 'drum' || preset.type === 'multisample';
      target = {
        kind: 'preset',
        preset: {
          ...summary,
          name: preset.name,
          type: supported ? preset.type : summary.type,
          createdAt: preset.createdAt,
        },
      };
      run.resolve(target);
      if (!supported) throw new Error('Unsupported saved preset type');
      const preflight = await preflightSavedPreset(preset);
      run.check();
      const label = queue.label(target);
      run.warn(preflight.warnings.map((warning) => `${label}: ${warning}`));
      if (preflight.errors.length) throw new Error(preflight.errors.join(' '));
      await waitForExportPaint();
      run.check();
      const patchBlob = await renderSavedPreset(preset, run.signal);
      run.check();
      downloadBlob(patchBlob, `${libraryPresetFolderNames([preset])[0]}.zip`);
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: noticeId(),
          type: 'success',
          title: 'Download requested',
          message: `The browser was asked to download "${preset.name}"${label.slice(preset.name.length)}. This does not copy it to your OP-XY.`,
          // The status line, or the hand-over notice, announces it.
          silent: true,
        },
      });
      return `Download requested for ${label}. Check your downloads; nothing has been copied to the OP-XY.`;
    } catch (error) {
      if (run.signal.aborted) throw error;
      console.error('Failed to download preset:', error);
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: noticeId(),
          type: 'error',
          title: 'Download failed',
          message: missing
            ? `${queue.quoted(target)} is no longer in the library. Nothing was downloaded.`
            : read
              ? `Could not prepare ${queue.quoted(target)} for download. Nothing was downloaded.`
              : `Could not read ${queue.quoted(target)} from the library. Nothing was downloaded.`,
          // The alert on the page announces the failure.
          silent: true,
        },
      });
      throw error;
    }
  };

  const downloadBatch = async (run: ExportRun, target: Target) => {
    let collection: LibraryCollection | undefined;
    // Batch warnings and failures name the batch, so they read apart from single downloads.
    let reportName = queue.label(target);
    if (target.kind === 'collection') {
      collection = (await indexedDB.getLibraryCollections()).find(
        (item) => item.id === target.collectionId,
      );
      if (!collection) {
        void loadCollections();
        throw new Error('Collection no longer exists');
      }
      run.check();
      const fetched: Target = { ...target, name: collection.name };
      run.resolve(fetched);
      reportName = queue.label(fetched);
    }
    const ids = collection
      ? [...collection.presetIds]
      : target.kind === 'selected'
        ? target.presetIds
        : [];
    if (!ids.length) throw new Error('Choose at least one preset to export');
    const snapshot: LibraryPreset[] = [];
    for (const id of ids) {
      run.check();
      const preset = (await indexedDB.getPreset(id)) as LibraryPreset | null;
      if (!preset) {
        void loadPresets();
        void loadCollections();
        throw new Error('A saved preset is missing. Refresh the library before exporting.');
      }
      snapshot.push(preset);
    }
    const archive = await buildLibraryBatchArchive(snapshot, {
      signal: run.signal,
      // Commit warnings synchronously, then let the browser paint before archive work.
      onPreflight: waitForExportPaint,
      onWarnings: (name, warnings) =>
        run.warn(warnings.map((warning) => `${reportName}, ${name}: ${warning}`)),
      onProgress: ({ completed, total, name }) =>
        run.progress(`Exporting ${completed} of ${total}: ${name}`),
    });
    run.check();
    const stem =
      sanitizeName(collection?.name ?? 'Selected presets')
        .trim()
        .replace(/^[. ]+|[. ]+$/g, '') || 'Library presets';
    downloadBlob(archive, `${stem}.zip`);
    return `${reportName}: Download requested for ${snapshot.length} ${snapshot.length === 1 ? 'preset' : 'presets'} in one ZIP. Check your downloads; nothing has been copied to the OP-XY.`;
  };

  const handleDownloadPreset = (summary: PresetSummary) =>
    queue.request({ kind: 'preset', preset: identity(summary) });

  const cancelWaitingDownload = (attempt: number) => {
    queue.cancel(attempt);
    // The focused button is about to disappear; keep keyboard users among the export controls.
    exportControls.current?.focus();
  };

  const handleToggleFavorite = async (preset: PresetSummary) => {
    try {
      const updatedPreset = await indexedDB.updatePresetMetadata(preset.id, {
        toggleFavorite: true,
      });
      latestPresetRequestRef.current++;
      setPresets((prev) => prev.map((p) => (p.id === preset.id ? updatedPreset : p)));
      queue.renamed(updatedPreset);

      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: noticeId(),
          type: 'success',
          title: updatedPreset.isFavorite ? 'Added to favorites' : 'Removed from favorites',
          message: `"${preset.name}" was ${updatedPreset.isFavorite ? 'added to' : 'removed from'} favorites.`,
        },
      });
    } catch (error) {
      console.error('Failed to toggle favorite:', error);
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: noticeId(),
          type: 'error',
          title: 'Update failed',
          message: 'Could not change the favorite. Try again.',
        },
      });
    }
  };

  const openMetadata = (preset: PresetSummary) => {
    stopLibraryPreview(false);
    editReturnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditing({
      id: preset.id,
      name: preset.name,
      description: typeof preset.description === 'string' ? preset.description : '',
      tags: Array.isArray(preset.tags) ? preset.tags.join(', ') : '',
    });
    setEditError('');
  };
  const saveMetadata = async () => {
    if (!editing || editBusy) return;
    const seen = new Set<string>();
    const tags = editing.tags
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => {
        const key = tag.toLocaleLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    if (tags.length > 12 || tags.some((tag) => tag.length > 30)) {
      setEditError('Use at most 12 tags, each no longer than 30 characters.');
      return;
    }
    setEditBusy(true);
    setEditError('');
    try {
      const updated = await indexedDB.updatePresetMetadata(editing.id, {
        description: editing.description.trim(),
        tags,
      });
      latestPresetRequestRef.current++;
      setPresets((prev) => prev.map((preset) => (preset.id === updated.id ? updated : preset)));
      queue.renamed(updated);
      setEditing(null);
    } catch {
      setEditError(
        'Could not save these details. The preset may have been deleted; refresh the library and try again.',
      );
    } finally {
      setEditBusy(false);
    }
  };

  const handleDeletePreset = (preset: PresetSummary) => {
    setPresetToDelete(preset);
    setIsConfirmModalOpen(true);
  };

  const handleBulkDelete = () => {
    setPresetToDelete({ id: 'bulk', name: 'Selected Presets' } as PresetSummary);
    setIsConfirmModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    try {
      if (
        presetToDelete?.id === 'bulk'
          ? visibleSelection.has(previewingId ?? '')
          : presetToDelete?.id === previewingId
      )
        stopLibraryPreview(false);
      if (presetToDelete?.id === 'bulk') {
        // Bulk delete
        const presetIds = Array.from(visibleSelection);
        await indexedDB.deletePresetsFromLibrary(presetIds);
        removeFromQueue(presetIds);
        setSelectedPresets(new Set());

        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: {
            id: noticeId(),
            type: 'success',
            title: presetIds.length === 1 ? 'Preset deleted' : 'Presets deleted',
            message: `Deleted ${presetIds.length} ${presetIds.length === 1 ? 'preset' : 'presets'} from the library.`,
          },
        });
      } else if (presetToDelete) {
        // Single delete
        await indexedDB.deletePresetFromLibrary(presetToDelete.id);
        removeFromQueue([presetToDelete.id]);

        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: {
            id: noticeId(),
            type: 'success',
            title: 'Preset deleted',
            message: `Deleted "${presetToDelete.name}" from the library.`,
          },
        });
      }

      // Refresh presets
      loadPresets();
      loadCollections();
    } catch (error) {
      console.error('Failed to delete preset(s):', error);
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: noticeId(),
          type: 'error',
          title: 'Delete failed',
          message:
            'Could not delete from the library. Refresh the library to see what is still saved.',
        },
      });
    } finally {
      setIsConfirmModalOpen(false);
      setPresetToDelete(null);
    }
  };

  const handleCancelDelete = () => {
    setIsConfirmModalOpen(false);
    setPresetToDelete(null);
  };

  // Handler for confirming preset load
  const handleConfirmLoadPreset = async () => {
    if (pendingPresetToLoad) {
      setIsLoadConfirmOpen(false);
      await actuallyLoadPreset(pendingPresetToLoad);
      setPendingPresetToLoad(null);
    }
  };

  // Handler for cancelling preset load
  const handleCancelLoadPreset = () => {
    setIsLoadConfirmOpen(false);
    setPendingPresetToLoad(null);
  };

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffInHours = (now.getTime() - date.getTime()) / (1000 * 60 * 60);

    if (diffInHours < 24) {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else if (diffInHours < 168) {
      // 7 days
      return date.toLocaleDateString([], { weekday: 'short' });
    } else {
      return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
  };

  const togglePresetSelection = (presetId: string) => {
    const newSelected = new Set(selectedPresets);
    if (newSelected.has(presetId)) {
      newSelected.delete(presetId);
    } else {
      newSelected.add(presetId);
    }
    setSelectedPresets(newSelected);
  };

  const selectAllPresets = () => {
    setSelectedPresets((current) => new Set([...current, ...paginatedPresets.map((p) => p.id)]));
  };

  const clearSelection = () => {
    setSelectedPresets(new Set());
  };

  const openCollectionDialog = (kind: 'create' | 'rename' | 'add') => {
    setCollectionError('');
    setCollectionDialog(kind);
    setCollectionName(kind === 'rename' ? (activeCollection?.name ?? '') : '');
    setCollectionTarget(collections[0]?.id ?? '');
  };
  const submitCollection = async () => {
    if (collectionBusy) return;
    setCollectionBusy(true);
    setCollectionError('');
    try {
      if (collectionDialog === 'create') {
        const created = await indexedDB.createLibraryCollection(collectionName);
        await loadCollections();
        chooseScope(created.id);
      } else if (collectionDialog === 'rename' && activeCollection) {
        await indexedDB.changeLibraryCollection(activeCollection.id, {
          type: 'rename',
          name: collectionName,
        });
        await loadCollections();
      } else if (collectionDialog === 'add') {
        if (!collectionTarget) throw new Error('Choose a collection');
        await indexedDB.changeLibraryCollection(collectionTarget, {
          type: 'add',
          presetIds: [...visibleSelection],
        });
        await loadCollections();
        setSelectedPresets(new Set());
      }
      setCollectionDialog(null);
    } catch (error) {
      setCollectionError(error instanceof Error ? error.message : 'Could not update collection');
      await loadCollections();
    } finally {
      setCollectionBusy(false);
    }
  };
  const changeMember = async (preset: PresetSummary, change: 'remove' | -1 | 1) => {
    if (!activeCollection || collectionBusy) return;
    setCollectionBusy(true);
    setCollectionError('');
    try {
      await indexedDB.changeLibraryCollection(
        activeCollection.id,
        change === 'remove'
          ? { type: 'remove', presetId: preset.id }
          : { type: 'move', presetId: preset.id, direction: change },
      );
      await loadCollections();
      setSortBy('collection');
    } catch (error) {
      setCollectionError(error instanceof Error ? error.message : 'Could not update collection');
      await loadCollections();
    } finally {
      setCollectionBusy(false);
    }
  };
  const confirmDeleteCollection = async () => {
    if (!activeCollection) return;
    setCollectionBusy(true);
    setCollectionError('');
    try {
      await indexedDB.deleteLibraryCollection(activeCollection.id);
      await loadCollections();
      chooseScope('all');
      setDeleteCollectionOpen(false);
    } catch (error) {
      setCollectionError(error instanceof Error ? error.message : 'Could not delete collection');
      setDeleteCollectionOpen(false);
      await loadCollections();
    } finally {
      setCollectionBusy(false);
    }
  };
  const startBatchExport = (kind: 'selected' | 'collection') => {
    if (kind === 'selected') queue.request({ kind: 'selected', presetIds: [...visibleSelection] });
    else if (activeCollection)
      queue.request({
        kind: 'collection',
        collectionId: activeCollection.id,
        name: activeCollection.name,
      });
  };

  const { active, waiting, reports } = queue.snapshot;
  const exportBusy = active !== null;
  const lastReport = reports[reports.length - 1];
  const exportStatus = active
    ? active.cancelling
      ? `Canceling ${queue.quoted(active.target)}…`
      : active.progress
        ? `${queue.label(active.target)}: ${active.progress}`
        : `Preparing ${queue.quoted(active.target)}…`
    : (lastReport?.line ?? '');
  // Outcomes the status line is not currently showing stay listed.
  const finishedReports = reports.filter(
    (report) => report.line && (active || report !== lastReport),
  );
  const exportWarnings = reports.flatMap((report) => report.warnings);
  const queueFeedback = queue.feedback(queue.snapshot);

  const tableContent = (
    <LibraryTableContent
      presets={paginatedPresets}
      allPresets={presets}
      selectedPresets={visibleSelection}
      onToggleSelection={togglePresetSelection}
      onSelectAll={selectAllPresets}
      onClearSelection={clearSelection}
      onToggleFavorite={handleToggleFavorite}
      onEditMetadata={openMetadata}
      onPreviewPreset={(summary) => void previewSummary(summary)}
      onStopPreview={() => stopLibraryPreview()}
      previewingId={previewingId}
      onLoadPreset={handleLoadPreset}
      onDownloadPreset={handleDownloadPreset}
      onDeletePreset={handleDeletePreset}
      collectionIds={activeCollection?.presetIds}
      onRemoveFromCollection={(preset) => void changeMember(preset, 'remove')}
      onMoveInCollection={(preset, direction) => void changeMember(preset, direction)}
      sortBy={sortBy}
      sortOrder={sortOrder}
      onSort={handleSort}
      isMobile={isMobile}
      formatDate={formatDate}
    />
  );

  return (
    <>
      <div className="studio-library-page">
        <div className="studio-library-layout">
          <aside className="studio-library-sidebar" aria-label="Library collections">
            <div className="studio-library-sidebar-top">
              <span>YOUR LIBRARY</span>
              <button
                type="button"
                className="studio-button-secondary"
                onClick={() => openCollectionDialog('create')}
              >
                New collection
              </button>
            </div>
            <details
              key={isMobile ? 'mobile' : 'desktop'}
              open={!isMobile}
              className="studio-library-collection-disclosure"
            >
              <summary>Browse collections</summary>
              <nav aria-label="Library sections" className="studio-library-nav">
                <button
                  type="button"
                  aria-current={scope === 'all' ? 'page' : undefined}
                  onClick={() => chooseScope('all')}
                >
                  <span>All presets</span>
                  <span>{presets.length}</span>
                </button>
                <button
                  type="button"
                  aria-current={scope === 'favorites' ? 'page' : undefined}
                  onClick={() => chooseScope('favorites')}
                >
                  <span>Favorites</span>
                  <span>{presets.filter((preset) => preset.isFavorite).length}</span>
                </button>
                <div className="studio-library-nav-heading">COLLECTIONS</div>
                {collections.map((collection) => (
                  <button
                    type="button"
                    key={collection.id}
                    aria-label={`Collection ${collection.name}`}
                    aria-current={scope === collection.id ? 'page' : undefined}
                    onClick={() => chooseScope(collection.id)}
                  >
                    <span>{collection.name}</span>
                    <span>{collection.presetIds.length}</span>
                  </button>
                ))}
                {collections.length === 0 && (
                  <p className="studio-library-nav-empty">
                    Group presets without copying their audio.
                  </p>
                )}
              </nav>
            </details>
          </aside>
          <div className="studio-library-main">
            <div className="studio-library-heading">
              <div>
                <p className="studio-library-eyebrow">SAVED SOUNDS</p>
                <h1 ref={libraryHeading} tabIndex={-1}>
                  {activeCollection?.name ?? (scope === 'favorites' ? 'Favorites' : 'All presets')}
                </h1>
                <p>
                  {activeCollection
                    ? `${activeCollection.presetIds.length} saved ${activeCollection.presetIds.length === 1 ? 'preset' : 'presets'} · ordered for export`
                    : scope === 'favorites'
                      ? 'Your marked sounds, ready to find again.'
                      : 'Search, preview, and organize sounds saved in this browser.'}
                </p>
              </div>
            </div>
            {activeCollection && (
              <div className="studio-library-collection-actions">
                <button
                  type="button"
                  className="studio-button-secondary"
                  onClick={() => openCollectionDialog('rename')}
                >
                  Rename collection
                </button>
                <button
                  type="button"
                  className="studio-button-secondary"
                  onClick={() => setDeleteCollectionOpen(true)}
                >
                  Delete collection
                </button>
                <button
                  type="button"
                  className="studio-button-primary"
                  disabled={exportBusy || activeCollection.presetIds.length === 0}
                  onClick={() => startBatchExport('collection')}
                >
                  Export collection ({activeCollection.presetIds.length})
                </button>
              </div>
            )}
            {loadError && (
              <div className="studio-library-load-error">
                <p role="alert" className="studio-message studio-message-error">
                  Could not load saved presets from this browser's storage.
                  {presets.length > 0 ? ' The list below may be out of date.' : ''}
                </p>
                <button
                  type="button"
                  className="studio-button-secondary"
                  onClick={() => void loadPresets()}
                >
                  Retry loading library
                </button>
              </div>
            )}
            {visibleSelection.size > 0 && (
              <div
                className="studio-library-selection-bar"
                role="group"
                aria-label="Selected preset actions"
              >
                <strong>{visibleSelection.size} selected</strong>
                <span className="studio-visually-hidden">
                  {visibleSelection.size === 1 ? ' preset' : ' presets'}
                </span>
                <button
                  type="button"
                  className="studio-button-secondary"
                  onClick={() => openCollectionDialog('add')}
                >
                  Add to collection
                </button>
                <button
                  type="button"
                  className="studio-button-primary"
                  disabled={exportBusy}
                  onClick={() => startBatchExport('selected')}
                >
                  Export selected
                </button>
                <button
                  type="button"
                  className="studio-button-secondary"
                  onClick={handleBulkDelete}
                >
                  Delete selected
                </button>
                <button type="button" className="studio-button-secondary" onClick={clearSelection}>
                  Clear selection
                </button>
              </div>
            )}
            {collectionError && !collectionDialog && (
              <p role="alert" className="studio-message studio-message-error">
                {collectionError}
              </p>
            )}
            {reports.map(
              (report) =>
                report.error && (
                  <p
                    key={report.attempt}
                    role="alert"
                    className="studio-message studio-message-error"
                  >
                    {report.error}
                  </p>
                ),
            )}
            {/* There from the start, so that each warning added to it is announced, and only it. */}
            <div
              role="log"
              aria-label="Export warnings"
              aria-live="polite"
              aria-relevant="additions"
            >
              {exportWarnings.length > 0 && (
                <div
                  aria-label="Library export preflight"
                  className="studio-message studio-message-warning"
                >
                  <strong>Review</strong>
                  <ul>
                    {exportWarnings.map((warning, index) => (
                      <li key={`${index}-${warning}`}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            {finishedReports.length > 0 && (
              <ul className="studio-library-finished" aria-label="Finished exports">
                {finishedReports.map((report) => (
                  <li key={report.attempt}>{report.line}</li>
                ))}
              </ul>
            )}
            {exportStatus && (
              <div
                ref={exportControls}
                className="studio-library-export-progress"
                role="group"
                aria-label={
                  active ? `Current export: ${queue.quoted(active.target)}` : 'Last export'
                }
                tabIndex={-1}
              >
                {/* Announced by the region below, so only one region ever speaks a change. */}
                <p role="status" aria-label="Library export status" aria-live="off">
                  {exportStatus}
                </p>
                {active && (
                  <button
                    key={active.id}
                    ref={cancelExportButton}
                    type="button"
                    className="studio-button-secondary"
                    // Stays focusable while canceling, so keyboard users are not dropped.
                    aria-disabled={active.cancelling || undefined}
                    onClick={() => queue.cancel(active.id)}
                  >
                    Cancel export
                  </button>
                )}
              </div>
            )}
            {/* Mounted from the start, so that what appears in it is announced. */}
            <p className="studio-visually-hidden" aria-live="polite" aria-atomic="true">
              {queue.snapshot.speaking === 'status' && exportStatus}
            </p>
            <p className="studio-library-queue-notice" aria-live="polite" aria-atomic="true">
              {queueFeedback && (
                <span key={queue.snapshot.feedback!.sequence}>{queueFeedback.message}</span>
              )}
            </p>
            {waiting.length > 0 && (
              <ul className="studio-library-queue" aria-label="Waiting downloads">
                {waiting.map(({ id, target }) => {
                  if (target.kind !== 'preset') return null;
                  const { preset } = target;
                  const described = `${preset.name} (${presetDetail(preset, queue.identities(queue.snapshot))})`;
                  return (
                    <li key={id}>
                      <span>Waiting to download: {described}</span>
                      <button
                        type="button"
                        className="studio-button-secondary"
                        data-waiting-download={id}
                        aria-label={`Cancel waiting download of ${described}`}
                        onClick={() => cancelWaitingDownload(id)}
                      >
                        Cancel
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <LibraryTable
              title={`${filteredPresets.length} ${filteredPresets.length === 1 ? 'preset' : 'presets'}`}
              headerStyle={{ gridTemplateColumns: 'minmax(0, 1fr)', gap: '.7rem' }}
              titleTooltip={
                <>
                  <h3>
                    <i
                      aria-hidden="true"
                      className="fas fa-shield-alt"
                      style={{ marginRight: '0.5rem' }}
                    ></i>
                    Privacy and data
                  </h3>
                  <p>
                    Library presets and their audio are stored in this browser on this device. The
                    library does not upload them.
                  </p>
                  <p style={{ fontSize: '0.8rem', opacity: 0.8 }}>
                    Clearing this browser's site data removes them, so keep project backups of
                    anything you need.
                  </p>
                </>
              }
              headerContent={
                <LibraryFilters
                  searchTerm={searchTerm}
                  onSearchChange={(value) => {
                    setSearchTerm(value);
                    setCurrentPage(1);
                  }}
                  filterType={filterType}
                  onFilterTypeChange={(value) => {
                    setFilterType(value);
                    setCurrentPage(1);
                  }}
                  filterFavorites={filterFavorites}
                  onFilterFavoritesChange={(value) => {
                    setFilterFavorites(value);
                    setCurrentPage(1);
                  }}
                  sortBy={sortBy}
                  onSortChange={(value) => {
                    setSortBy(value);
                    setSortOrder(value === 'date' ? 'desc' : 'asc');
                    setCurrentPage(1);
                  }}
                  sortOrder={sortOrder}
                  onToggleSortOrder={() =>
                    setSortOrder((current) => (current === 'asc' ? 'desc' : 'asc'))
                  }
                  inCollection={Boolean(activeCollection)}
                />
              }
              footerContent={
                !isMobile && (
                  <LibraryPagination
                    currentPage={visiblePage}
                    totalPages={totalPages}
                    onPageChange={setCurrentPage}
                    isMobile={isMobile}
                  />
                )
              }
              isLoading={isLoading}
              emptyState={
                <div className="studio-library-empty" style={{ margin: '1rem' }}>
                  {loadError ? (
                    <>
                      <p role="status">
                        <strong>Library unavailable</strong>
                      </p>
                      <p>Saved presets could not be read. Use Retry loading library above.</p>
                    </>
                  ) : presets.length === 0 ? (
                    <>
                      <p role="status">
                        <strong>No saved presets yet</strong>
                      </p>
                      <p>
                        Build an instrument, then choose Save to library in its editor. Saved
                        presets appear here and stay in this browser.
                      </p>
                      <div className="studio-action-row">
                        <button
                          type="button"
                          className="studio-button-primary"
                          onClick={() => openWorkspace('drum')}
                        >
                          Build a drum kit
                        </button>
                        <button
                          type="button"
                          className="studio-button-secondary"
                          onClick={() => openWorkspace('multisample')}
                        >
                          Make a multisample instrument
                        </button>
                      </div>
                    </>
                  ) : hasFilters && scopePresetCount > 0 ? (
                    <>
                      <p role="status">
                        <strong>No presets match your search</strong>
                      </p>
                      <p>
                        {scopePresetCount}{' '}
                        {scopePresetCount === 1
                          ? 'preset in this section is'
                          : 'presets in this section are'}{' '}
                        hidden by the search or filters above.
                      </p>
                      <div className="studio-action-row">
                        <button
                          type="button"
                          className="studio-button-primary"
                          onClick={clearFilters}
                        >
                          Clear search and filters
                        </button>
                        {scope !== 'all' && (
                          <button
                            type="button"
                            className="studio-button-secondary"
                            onClick={() => chooseScope('all')}
                          >
                            Browse all presets
                          </button>
                        )}
                      </div>
                    </>
                  ) : activeCollection ? (
                    <>
                      <p role="status">
                        <strong>This collection is empty</strong>
                      </p>
                      <p>
                        Open All presets, select the presets you want, then choose Add to
                        collection. Collections reference presets without copying their audio.
                      </p>
                      <div className="studio-action-row">
                        <button
                          type="button"
                          className="studio-button-primary"
                          onClick={() => chooseScope('all')}
                        >
                          Browse all presets
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p role="status">
                        <strong>
                          {scope === 'favorites'
                            ? 'No favorites yet'
                            : 'This section is no longer available'}
                        </strong>
                      </p>
                      <p>
                        {scope === 'favorites'
                          ? 'Use the star on a preset to mark it as a favorite.'
                          : 'The collection may have been deleted. Your saved presets are still in All presets.'}
                      </p>
                      <div className="studio-action-row">
                        <button
                          type="button"
                          className="studio-button-primary"
                          onClick={() => chooseScope('all')}
                        >
                          Browse all presets
                        </button>
                      </div>
                    </>
                  )}
                </div>
              }
              tableContent={filteredPresets.length > 0 ? tableContent : undefined}
            />

            {previewMessage && (
              <div>
                <p role="status" aria-label="Library preview status">
                  {previewMessage}
                </p>
                {previewingId && (
                  <button type="button" onClick={() => stopLibraryPreview()}>
                    Stop library preview
                  </button>
                )}
              </div>
            )}

            {/* Mobile pagination controls below cards only */}
            {isMobile && filteredPresets.length > pageSize && (
              <LibraryPagination
                currentPage={visiblePage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                isMobile={isMobile}
              />
            )}
          </div>
        </div>
      </div>
      {collectionDialog && (
        <AccessibleDialog
          labelledBy="library-collection-title"
          onClose={() => {
            if (!collectionBusy) setCollectionDialog(null);
          }}
        >
          <div className="studio-dialog-heading">
            <h2 id="library-collection-title">
              {collectionDialog === 'create'
                ? 'New collection'
                : collectionDialog === 'rename'
                  ? 'Rename collection'
                  : 'Add to collection'}
            </h2>
            <button
              type="button"
              className="studio-icon-button"
              aria-label="Close collection dialog"
              disabled={collectionBusy}
              onClick={() => setCollectionDialog(null)}
            >
              ×
            </button>
          </div>
          {collectionDialog === 'add' ? (
            <>
              <p>
                Add {visibleSelection.size} selected{' '}
                {visibleSelection.size === 1 ? 'preset' : 'presets'} without copying audio.
              </p>
              <label className="studio-name-field">
                Choose collection
                <select
                  aria-label="Choose collection"
                  value={collectionTarget}
                  onChange={(event) => setCollectionTarget(event.target.value)}
                >
                  {collections.map((collection) => (
                    <option key={collection.id} value={collection.id}>
                      {collection.name}
                    </option>
                  ))}
                </select>
              </label>
              {collections.length === 0 && (
                <p>
                  No collections yet. Cancel this dialog, choose New collection, then return to All
                  presets to select and add sounds.
                </p>
              )}
            </>
          ) : (
            <label className="studio-name-field">
              Collection name
              <input
                aria-label="Collection name"
                value={collectionName}
                maxLength={80}
                onChange={(event) => setCollectionName(event.target.value)}
              />
            </label>
          )}
          {collectionError && (
            <p role="alert" className="studio-message studio-message-error">
              {collectionError}
            </p>
          )}
          <div className="studio-dialog-actions">
            <button
              type="button"
              className="studio-button-secondary"
              disabled={collectionBusy}
              onClick={() => setCollectionDialog(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="studio-button-primary"
              disabled={
                collectionBusy ||
                (collectionDialog === 'add' ? !collectionTarget : !collectionName.trim())
              }
              onClick={() => void submitCollection()}
            >
              {collectionDialog === 'create'
                ? 'Create collection'
                : collectionDialog === 'rename'
                  ? 'Save collection name'
                  : 'Add to collection'}
            </button>
          </div>
        </AccessibleDialog>
      )}
      <ConfirmationModal
        isOpen={deleteCollectionOpen}
        onConfirm={confirmDeleteCollection}
        onCancel={() => setDeleteCollectionOpen(false)}
        message={`Delete collection "${activeCollection?.name ?? ''}"? Saved presets and their audio will remain in the library.`}
      />
      {editing && (
        <AccessibleDialog
          labelledBy="library-details-title"
          onClose={() => {
            if (!editBusy) setEditing(null);
          }}
          returnFocus={editReturnFocus.current}
        >
          <div className="studio-dialog-heading">
            <h2 id="library-details-title">Edit details for {editing.name}</h2>
            <button
              type="button"
              className="studio-icon-button"
              aria-label="Close preset details"
              onClick={() => setEditing(null)}
              disabled={editBusy}
            >
              ×
            </button>
          </div>
          <p>
            These notes organize this saved preset locally. Its audio and the current instrument
            stay unchanged.
          </p>
          <label
            className="studio-name-field"
            style={{ display: 'grid', gap: 8, marginBlock: '1rem' }}
          >
            Description
            <textarea
              style={{
                width: '100%',
                minWidth: 0,
                boxSizing: 'border-box',
                padding: '.65rem',
                background: 'var(--studio-recess)',
                color: 'var(--studio-text)',
                border: '1px solid var(--studio-border)',
                font: 'inherit',
              }}
              aria-label="Preset description"
              value={editing.description}
              maxLength={280}
              rows={3}
              onChange={(event) =>
                setEditing((current) =>
                  current ? { ...current, description: event.target.value } : current,
                )
              }
            />
          </label>
          <label
            className="studio-name-field"
            style={{ display: 'grid', gap: 8, marginBlock: '1rem' }}
          >
            Tags, separated by commas
            <input
              aria-label="Preset tags"
              value={editing.tags}
              maxLength={400}
              onChange={(event) =>
                setEditing((current) =>
                  current ? { ...current, tags: event.target.value } : current,
                )
              }
            />
          </label>
          <p>
            Up to 12 tags, 30 characters each. Search finds preset names, descriptions, and tags.
          </p>
          {editError && (
            <p role="alert" className="studio-message studio-message-error">
              {editError}
            </p>
          )}
          <div className="studio-dialog-actions">
            <button
              type="button"
              className="studio-button-secondary"
              disabled={editBusy}
              onClick={() => setEditing(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="studio-button-primary"
              disabled={editBusy}
              onClick={() => void saveMetadata()}
            >
              {editBusy ? 'Saving…' : 'Save details'}
            </button>
          </div>
        </AccessibleDialog>
      )}
      <ConfirmationModal
        isOpen={isConfirmModalOpen}
        onConfirm={handleConfirmDelete}
        onCancel={handleCancelDelete}
        message={
          presetToDelete?.id === 'bulk'
            ? `Delete the ${visibleSelection.size} selected ${visibleSelection.size === 1 ? 'preset' : 'presets'} from the library? This cannot be undone.`
            : `Delete "${presetToDelete?.name}" from the library? This cannot be undone.`
        }
      />
      {/* Confirmation for preset loading */}
      <ConfirmationModal
        isOpen={isLoadConfirmOpen}
        onConfirm={handleConfirmLoadPreset}
        onCancel={handleCancelLoadPreset}
        message={
          pendingPresetToLoad
            ? `Loading "${pendingPresetToLoad.name}" replaces your current ${pendingPresetToLoad.type === 'drum' ? 'drum kit' : 'playable instrument'}. Your other instrument stays unchanged. Load it?`
            : ''
        }
      />
    </>
  );
}
