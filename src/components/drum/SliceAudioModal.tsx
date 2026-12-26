import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useProjectGeneration, type AppState, type DrumSample } from '../../context/AppContext';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { audioContextManager } from '../../utils/audioContext';
import {
  SLICE_LIMITS,
  analyzeSlices,
  inspectSliceSource,
  planSliceApplication,
  prepareSliceApplication,
  type PreparedSliceApplication,
  type ProjectAudioAsset,
  type SliceSource,
} from '../../utils/audioSlicing';
import { previewFrameAtTime, type FrameRange } from '../../utils/loopEditing';
import { shouldIgnoreKeyboardKeyDown } from '../../utils/keyboardOwnership';
import { useStudioCanvasColors } from '../../hooks/useStudioCanvasTheme';
import { useOwnedDialog } from '../../hooks/useOwnedDialog';
import { useResampleConsent } from '../../hooks/useResampleConsent';
import { nativeRateFailure, parseNativeAudioHeader } from '../../utils/nativeAudioDecoder';
import { MINIMUM_SOURCE_SAMPLE_RATE } from '../../utils/sampleRate';
import { resampledImportNotice } from '../../utils/sampleRateStatus';
import { freePads, replaceBlockedText, slicePadText } from '../../utils/drumPlaces';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { editorHeading } from '../../utils/editorHeading';
import { AdvancedSection } from '../common/AdvancedSection';
import { SliceKeyboardMapping, SLICE_DRAG_TYPE, SLICE_PAD_GROUPS } from './SliceKeyboardMapping';

const PLAYBACK_FAILURE = 'Could not play this sound. Check audio output and try again.';
/** How sounds are found, unless someone changes it. */
const DETECTION = { sensitivity: 0.5, spacingMs: 20 };
const PREPARING = 'Preparing sounds...';

export type SliceSourceRequest =
  | { kind: 'existing'; source: SliceSource }
  | { kind: 'file'; file: File };

interface Props {
  isOpen: boolean;
  onClose: () => void;
  request: SliceSourceRequest | null;
  existingSamples: readonly DrumSample[];
  projectAssets: readonly ProjectAudioAsset[];
  midiNoteMapping: 'C3' | 'C4';
  commitResult: AppState['sliceCommitResult'];
  onApply: (operationId: string, prepared: PreparedSliceApplication) => void;
  analyzeAudio?: typeof analyzeSlices;
  prepareApplication?: typeof prepareSliceApplication;
}

interface SoundRange extends FrameRange {
  id: string;
}
type ConfirmAction = 'analyze' | 'reset';

const colors = {
  bg: 'var(--color-bg-primary)',
  alt: 'var(--color-bg-secondary)',
  border: 'var(--color-border-medium)',
  text: 'var(--color-text-primary)',
  action: 'var(--color-interactive-focus)',
};
const buttonStyle = {
  minHeight: '44px',
  padding: '.55rem .85rem',
  border: `1px solid ${colors.border}`,
  borderRadius: '4px',
  font: 'inherit',
  cursor: 'pointer',
} as const;
const inputStyle = {
  boxSizing: 'border-box',
  width: '9rem',
  maxWidth: '100%',
  minHeight: '40px',
} as const;

export function SliceAudioModal({
  isOpen,
  onClose,
  request,
  existingSamples,
  projectAssets,
  midiNoteMapping,
  commitResult,
  onApply,
  analyzeAudio = analyzeSlices,
  prepareApplication = prepareSliceApplication,
}: Props) {
  const { requestConsent, cancelConsent, consentDialog, awaitingConsent } = useResampleConsent();
  const modalRef = useRef<HTMLDivElement>(null),
    overviewRef = useRef<HTMLCanvasElement>(null),
    selectedCanvasRef = useRef<HTMLCanvasElement>(null);
  const canvasColors = useStudioCanvasColors(),
    abortRef = useRef<AbortController | null>(null),
    /** Set while a source is read and its sounds are looked for, which begins again if it is cut off. */
    loadingRef = useRef<AbortController | null>(null),
    generationRef = useRef(0),
    editGenerationRef = useRef(0),
    rangeSequenceRef = useRef(0);
  const noteRef = useRef<string | null>(null),
    playRequestRef = useRef(0),
    clockRef = useRef<{
      startedAt: number;
      startFrame: number;
      sample: FrameRange;
      loop: FrameRange;
      loopEnabled: boolean;
      sampleRate: number;
      playbackRate: number;
      reverse: boolean;
    } | null>(null);
  const sourceRef = useRef<SliceSource | null>(null),
    rangesRef = useRef<SoundRange[]>([]),
    transportRef = useRef<'stopped' | 'playing'>('stopped'),
    busyRef = useRef(false),
    openRef = useRef(isOpen),
    pendingCommitRef = useRef<string | null>(null);
  const dragRef = useRef<{
    edge: 'start' | 'end';
    pointerId: number;
    before: SoundRange;
    zoom: FrameRange;
  } | null>(null);
  const { playWithADSR, releaseNote } = useAudioPlayer();
  const [source, setSourceState] = useState<SliceSource | null>(null),
    [ranges, setRangesState] = useState<SoundRange[]>([]),
    [selectedId, setSelectedIdState] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
      Record<string, { text: string; initialText: string; frame: number }>
    >({}),
    [sensitivity, setSensitivity] = useState(DETECTION.sensitivity),
    [spacingMs, setSpacingMs] = useState(DETECTION.spacingMs);
  const [transport, setTransportState] = useState<'stopped' | 'playing'>('stopped'),
    [busy, setBusy] = useState(''),
    [progress, setProgress] = useState(0),
    [error, setError] = useState('');
  const [edited, setEdited] = useState(false),
    [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null),
    [overflowAccepted, setOverflowAccepted] = useState(false);
  const [mapping, setMapping] = useState<Record<string, number>>({}),
    /** The free pads that the slices were given at the start. Only what differs from it is a change. */
    [startMapping, setStartMapping] = useState<Record<string, number>>({}),
    [destination, setDestination] = useState(0),
    [replacement, setReplacement] = useState<{
      rangeId: string;
      keyIndex: number;
      stagedRangeId?: string;
      /** The sound that the question names. A yes says nothing about any other one. */
      sound?: DrumSample;
    } | null>(null);
  const [replacementApprovals, setReplacementApprovals] = useState<Record<number, DrumSample>>({});
  const [unassignments, setUnassignments] = useState<Record<number, DrumSample>>({});
  // Detection settings last used to analyze; a later change is unsaved work even before detecting again.
  const initialAnalysisRef = useRef<{
    ranges: readonly FrameRange[];
    sensitivity: number;
    spacingMs: number;
  } | null>(null);
  const [detectionBaseline, setDetectionBaseline] = useState(DETECTION),
    [closeConfirm, setCloseConfirm] = useState(false);
  const closeReturnFocusRef = useRef<HTMLElement | null>(null);
  const focusAfter = useRef<HTMLElement | null>(null);
  const focusKeepEditing = useCallback((node: HTMLButtonElement | null) => {
    node?.focus();
  }, []);
  // Also when the question that is open names another sound: Keep is the answer that changes nothing.
  const keepButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!replacement) return;
    keepButton.current?.closest('[role="alert"]')?.scrollIntoView?.({ block: 'nearest' });
    keepButton.current?.focus();
  }, [replacement]);
  useEffect(() => {
    const stale = Object.keys(unassignments).filter(
      (key) => unassignments[Number(key)] !== existingSamples[Number(key)],
    );
    if (!stale.length) return;
    setUnassignments((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !stale.includes(key))),
    );
    setError(
      `Pad ${stale.map((key) => Number(key) + 1).join(', ')} changed. Its unassignment was cancelled; select it again to review the current sound.`,
    );
  }, [existingSamples, unassignments]);

  const decisionPending = confirmAction !== null || replacement !== null || closeConfirm,
    mutationsDisabled = Boolean(busy) || decisionPending;
  openRef.current = isOpen;
  // The sounds are cut for the project that is open now, until the window closes.
  const projectGeneration = useProjectGeneration(),
    cutFor = useRef<number | undefined>(undefined);
  cutFor.current = isOpen ? (cutFor.current ?? projectGeneration) : undefined;
  const setSource = useCallback((value: SliceSource | null) => {
    sourceRef.current = value;
    setSourceState(value);
  }, []);
  const setBusyValue = useCallback((value: string) => {
    busyRef.current = Boolean(value);
    setBusy(value);
  }, []);
  const setRanges = useCallback(
    (value: SoundRange[] | ((current: SoundRange[]) => SoundRange[])) =>
      setRangesState((current) => {
        const next = typeof value === 'function' ? value(current) : value;
        rangesRef.current = next;
        return next;
      }),
    [],
  );
  const setTransport = useCallback((value: 'stopped' | 'playing') => {
    transportRef.current = value;
    setTransportState(value);
  }, []);
  const stop = useCallback(() => {
    playRequestRef.current += 1;
    const note = noteRef.current;
    noteRef.current = null;
    if (note) releaseNote(note, true);
    clockRef.current = null;
    setTransport('stopped');
  }, [releaseNote, setTransport]);
  const selectSound = useCallback(
    (id: string) => {
      if (id !== selectedId) stop();
      setSelectedIdState(id);
      setDrafts({});
    },
    [selectedId, stop],
  );
  const samplesRef = useRef(existingSamples);
  samplesRef.current = existingSamples;
  const acceptRanges = useCallback(
    (values: readonly FrameRange[]) => {
      const next = values
        .filter((value) => value.end > value.start)
        .slice(0, SLICE_LIMITS.sliceCount)
        .map((value) => ({
          id: `sound-${++rangeSequenceRef.current}`,
          start: value.start,
          end: value.end,
        }));
      setRanges(next);
      setSelectedIdState(next[0]?.id ?? null);
      setDrafts({});
      setEdited(false);
      const free = freePads(samplesRef.current),
        placed = Object.fromEntries(
          next.slice(0, free.length).map(({ id }, index) => [id, free[index]]),
        );
      setMapping(placed);
      setStartMapping(placed);
      setReplacement(null);
      setReplacementApprovals({});
      setUnassignments({});
      setConfirmAction(null);
      setOverflowAccepted(false);
    },
    [setRanges],
  );

  const runAnalysis = useCallback(
    async (loaded: SliceSource, controller: AbortController) => {
      const editGeneration = ++editGenerationRef.current;
      setBusyValue('Finding sounds...');
      setError('');
      setProgress(0);
      try {
        const result = await analyzeAudio(
          loaded.audioBuffer,
          {
            sensitivity,
            minimumSpacingFrames: Math.max(
              1,
              Math.round((spacingMs * loaded.audioBuffer.sampleRate) / 1000),
            ),
          },
          { signal: controller.signal, onProgress: setProgress },
        );
        if (
          controller.signal.aborted ||
          sourceRef.current !== loaded ||
          editGeneration !== editGenerationRef.current ||
          !openRef.current
        )
          return;
        if (!initialAnalysisRef.current) {
          initialAnalysisRef.current = {
            ranges: result.ranges.map(({ start, end }) => ({ start, end })),
            sensitivity,
            spacingMs,
          };
          setDetectionBaseline({ sensitivity, spacingMs });
        }
        acceptRanges(result.ranges);
        if (result.reason === 'no-onsets')
          setError(
            'No sounds found. Use Add sound to begin manually, or change the detection under Advanced.',
          );
      } catch (reason) {
        if ((reason as Error).name !== 'AbortError' && !controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : 'Slice analysis failed');
      } finally {
        if (
          !controller.signal.aborted &&
          editGeneration === editGenerationRef.current &&
          openRef.current
        )
          setBusyValue('');
      }
    },
    [acceptRanges, analyzeAudio, sensitivity, setBusyValue, spacingMs],
  );

  useEffect(() => {
    if (!isOpen || !request) return;
    // A retained source snapshot already owns this draft. Effect refreshes must not reanalyze it.
    const retained = sourceRef.current;
    if (
      retained &&
      !loadingRef.current &&
      (request.kind === 'existing' ? retained === request.source : retained.file === request.file)
    )
      return;
    const generation = ++generationRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = loadingRef.current = controller;
    stop();
    pendingCommitRef.current = null;
    initialAnalysisRef.current = null;
    setDetectionBaseline({ sensitivity, spacingMs });
    setSource(null);
    acceptRanges([]);
    setCloseConfirm(false);
    setError('');
    setBusyValue(request.kind === 'file' ? 'Reading source...' : '');
    setProgress(0);
    const load = async () => {
      try {
        let loaded: SliceSource;
        if (request.kind === 'existing') loaded = request.source;
        else {
          if (!request.file.size || request.file.size > SLICE_LIMITS.sourceFileBytes)
            throw new Error('Slice source must be a nonempty WAV or AIFF no larger than 64 MiB');
          const bytes = await request.file.arrayBuffer();
          if (controller.signal.aborted || generation !== generationRef.current) return;
          const dimensions = parseNativeAudioHeader(bytes);
          const checkDecodedSize = (rate: number) => {
            if (
              Math.ceil((dimensions.frames * rate) / dimensions.sampleRate) *
                dimensions.channels *
                4 >
              SLICE_LIMITS.decodedSourceBytes
            )
              throw new Error('Decoded source exceeds the 64 MiB slicing limit at the decode rate');
          };
          checkDecodedSize(dimensions.sampleRate);
          setBusyValue('Decoding source...');
          const decode = (allowResampled = false, decodedRate?: number) => {
            // Low-rate headers reach the central native limitation before consent.
            // Accepted fallback validates the unchanged payload floor at its decode rate.
            if (dimensions.sampleRate >= MINIMUM_SOURCE_SAMPLE_RATE || allowResampled)
              inspectSliceSource(bytes, request.file.name, decodedRate);
            return readAudioMetadataFromArrayBuffer(
              bytes,
              request.file.name,
              request.file.size,
              midiNoteMapping,
              allowResampled,
            );
          };
          let metadata;
          try {
            metadata = await decode();
          } catch (error) {
            const failure = nativeRateFailure(error);
            if (!failure) throw error;
            if (
              !(await requestConsent(failure.message)) ||
              controller.signal.aborted ||
              generation !== generationRef.current
            ) {
              if (!controller.signal.aborted && generation === generationRef.current)
                setBusyValue('');
              return;
            }
            const context = await audioContextManager.getAudioContext();
            checkDecodedSize(context.sampleRate);
            metadata = await decode(true, context.sampleRate);
          }
          if (controller.signal.aborted || generation !== generationRef.current) return;
          loaded = {
            audioBuffer: metadata.audioBuffer,
            file: request.file,
            metadata,
            existingIndex: null,
          };
        }
        planSliceApplication({
          source: loaded.audioBuffer,
          ranges: [{ start: 0, end: loaded.audioBuffer.length }],
          existingSamples: projectAssets,
          retainExternalSource: loaded.existingIndex === null,
          sourceFileBytes: loaded.file.size,
        });
        if (controller.signal.aborted || generation !== generationRef.current) return;
        setSource(loaded);
        await runAnalysis(loaded, controller);
      } catch (reason) {
        if (!controller.signal.aborted && generation === generationRef.current) {
          setBusyValue('');
          setError(reason instanceof Error ? reason.message : 'Could not load slicing source');
        }
      }
    };
    void load().finally(() => {
      if (loadingRef.current === controller) loadingRef.current = null;
    });
    return () => {
      controller.abort();
      cancelConsent();
    };
    // A request identifies the source snapshot. Live project edits do not restart decode/analysis,
    // and neither does another project that names the keys in the other way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, request]);
  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      editGenerationRef.current += 1;
      busyRef.current = false;
      stop();
      setSource(null);
      setCloseConfirm(false);
    }
  }, [isOpen, setSource, stop]);
  useEffect(
    () => () => {
      abortRef.current?.abort();
      editGenerationRef.current += 1;
      stop();
    },
    [stop],
  );
  useEffect(() => {
    if (!commitResult || commitResult.operationId !== pendingCommitRef.current) return;
    pendingCommitRef.current = null;
    if (commitResult.status === 'committed') {
      stop();
      focusAfter.current = editorHeading();
      onClose();
      return;
    }
    setBusyValue('');
    setError(
      commitResult.error ?? 'The project changed while slicing. No sounds were added; retry.',
    );
  }, [commitResult, onClose, setBusyValue, stop]);

  const selectedIndex = Math.max(
      0,
      ranges.findIndex((range) => range.id === selectedId),
    ),
    selected = ranges[selectedIndex];
  const assignedCount = Object.keys(mapping).length,
    overflowCount = Math.max(0, ranges.length - assignedCount);
  const destinationRangeId = Object.entries(mapping).find(([, key]) => key === destination)?.[0];
  const visibleSamples = useMemo(
    () =>
      existingSamples.map((sample, index) =>
        unassignments[index] === sample ? { ...sample, isLoaded: false } : sample,
      ),
    [existingSamples, unassignments],
  );
  const taken = new Set(Object.values(mapping)),
    openPads = freePads(visibleSamples).filter((padIndex) => !taken.has(padIndex)),
    movedCount = ranges.filter(({ id }) => mapping[id] !== startMapping[id]).length;
  const longCount = source
    ? ranges.filter((range) => (range.end - range.start) / source.audioBuffer.sampleRate > 20)
        .length
    : 0;
  const selectedZoom = useCallback(
    (range: SoundRange): FrameRange => {
      if (!source) return range;
      const context = Math.max(
        1,
        Math.round(Math.max(range.end - range.start, source.audioBuffer.sampleRate * 0.05) * 0.12),
      );
      return {
        start: Math.max(0, range.start - context),
        end: Math.min(source.audioBuffer.length, range.end + context),
      };
    },
    [source],
  );
  const drawWave = useCallback(
    (canvas: HTMLCanvasElement | null, windowRange: FrameRange, highlight?: SoundRange) => {
      if (!canvas || !source) return;
      const context = canvas.getContext('2d');
      if (!context) return;
      const rect = canvas.getBoundingClientRect(),
        width = Math.max(1, Math.round(rect.width || 640)),
        height = Math.round(rect.height || 100);
      canvas.width = width;
      canvas.height = height;
      context.fillStyle = canvasColors.outside;
      context.fillRect(0, 0, width, height);
      const channels = Array.from({ length: source.audioBuffer.numberOfChannels }, (_, channel) =>
          source.audioBuffer.getChannelData(channel),
        ),
        span = Math.max(1, windowRange.end - windowRange.start),
        step = Math.max(1, Math.ceil(span / width)),
        stride = Math.max(1, Math.ceil(step / 48));
      context.fillStyle = canvasColors.waveform;
      for (let pixel = 0; pixel < width; pixel += 1) {
        let peak = 0;
        const from = windowRange.start + Math.floor((pixel * span) / width);
        for (let offset = 0; offset < step; offset += stride) {
          const frame = from + offset;
          if (frame >= windowRange.end) break;
          for (const channel of channels) peak = Math.max(peak, Math.abs(channel[frame]));
        }
        context.fillRect(pixel, ((1 - peak) * height) / 2, 1, Math.max(1, peak * height));
      }
      if (highlight) {
        const x1 = ((highlight.start - windowRange.start) / span) * width,
          x2 = ((highlight.end - windowRange.start) / span) * width;
        context.fillStyle = canvasColors.accent;
        context.globalAlpha = 0.16;
        context.fillRect(x1, 0, Math.max(1, x2 - x1), height);
        context.globalAlpha = 1;
        context.strokeStyle = canvasColors.accent;
        context.lineWidth = 3;
        for (const x of [x1, x2]) {
          context.beginPath();
          context.moveTo(x, 0);
          context.lineTo(x, height);
          context.stroke();
        }
      }
    },
    [canvasColors, source],
  );
  const draw = useCallback(() => {
    if (!source) return;
    drawWave(overviewRef.current, { start: 0, end: source.audioBuffer.length }, selected);
    if (selected)
      drawWave(
        selectedCanvasRef.current,
        dragRef.current?.zoom ?? selectedZoom(selected),
        selected,
      );
  }, [drawWave, selected, selectedZoom, source]);
  useEffect(() => {
    if (!isOpen) return;
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [draw, isOpen]);

  const updateRange = useCallback(
    (id: string, edge: 'start' | 'end', frame: number) => {
      if (!source || transportRef.current !== 'stopped' || busyRef.current || decisionPending)
        return;
      setRanges((current) =>
        current.map((range) => {
          if (range.id !== id) return range;
          const value = Math.round(
            Number.isFinite(frame) ? frame : edge === 'start' ? range.start : range.end,
          );
          return edge === 'start'
            ? { ...range, start: Math.max(0, Math.min(range.end - 1, value)) }
            : {
                ...range,
                end: Math.max(range.start + 1, Math.min(source.audioBuffer.length, value)),
              };
        }),
      );
      setEdited(true);
      setOverflowAccepted(false);
    },
    [decisionPending, setRanges, source],
  );
  const frameFromSelectedPointer = useCallback((clientX: number, zoom: FrameRange) => {
    const canvas = selectedCanvasRef.current;
    if (!canvas) return zoom.start;
    const rect = canvas.getBoundingClientRect();
    return Math.round(
      zoom.start +
        Math.max(0, Math.min(1, (clientX - rect.left) / (rect.width || 1))) *
          (zoom.end - zoom.start),
    );
  }, []);
  const onSelectedPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!selected || transport !== 'stopped' || busyRef.current || decisionPending) return;
    const zoom = selectedZoom(selected),
      frame = frameFromSelectedPointer(event.clientX, zoom),
      edge = Math.abs(frame - selected.start) <= Math.abs(frame - selected.end) ? 'start' : 'end';
    dragRef.current = { edge, pointerId: event.pointerId, before: { ...selected }, zoom };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateRange(selected.id, edge, frame);
    event.preventDefault();
  };
  useEffect(() => {
    if (!isOpen) return;
    const move = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (drag?.pointerId === event.pointerId && selectedId) {
        updateRange(selectedId, drag.edge, frameFromSelectedPointer(event.clientX, drag.zoom));
        event.preventDefault();
      }
    };
    const end = (event: PointerEvent) => {
      if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
    };
    const cancel = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (drag?.pointerId === event.pointerId && !decisionPending) {
        setRanges((current) =>
          current.map((range) => (range.id === drag.before.id ? drag.before : range)),
        );
        dragRef.current = null;
      }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', cancel);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', cancel);
    };
  }, [decisionPending, frameFromSelectedPointer, isOpen, selectedId, setRanges, updateRange]);

  const playRange = useCallback(
    async (range: FrameRange, clock = false) => {
      if (!source || busyRef.current || !openRef.current) return;
      stop();
      setError((current) => (current === PLAYBACK_FAILURE ? '' : current));
      const requestId = ++playRequestRef.current,
        requested = `slice-preview-${Date.now()}-${requestId}`;
      let owned = requested;
      const result = await playWithADSR(source.audioBuffer, requested, {
        inFrame: range.start,
        outFrame: range.end,
        adsr: { attack: 0, decay: 0, sustain: 32767, release: 0 },
        onEnded: () => {
          if (requestId !== playRequestRef.current || noteRef.current !== owned) return;
          noteRef.current = null;
          clockRef.current = null;
          setTransport('stopped');
        },
      });
      owned = typeof result === 'string' ? result : requested;
      if (requestId !== playRequestRef.current || !openRef.current || busyRef.current) {
        if (typeof result === 'string') releaseNote(result, true);
        return;
      }
      if (result === null) {
        stop();
        setError(PLAYBACK_FAILURE);
        return;
      }
      noteRef.current = owned;
      if (clock)
        clockRef.current = {
          startedAt: audioContextManager.getCurrentTime() ?? 0,
          startFrame: range.start,
          sample: { ...range },
          loop: { ...range },
          loopEnabled: false,
          sampleRate: source.audioBuffer.sampleRate,
          playbackRate: 1,
          reverse: false,
        };
      setTransport('playing');
    },
    [playWithADSR, releaseNote, setTransport, source, stop],
  );
  const auditionSound = useCallback(
    (range: SoundRange) => {
      setSelectedIdState(range.id);
      setDrafts({});
      void playRange(range);
    },
    [playRange],
  );
  const splitAt = useCallback(
    (frame: number, whilePlaying = false) => {
      if (
        !source ||
        busyRef.current ||
        decisionPending ||
        (!whilePlaying && transportRef.current !== 'stopped') ||
        rangesRef.current.length >= SLICE_LIMITS.sliceCount
      )
        return;
      const containing = rangesRef.current.find(
        (range) => frame > range.start && frame < range.end,
      );
      if (!containing) return;
      const added: SoundRange = {
        id: `sound-${++rangeSequenceRef.current}`,
        start: frame,
        end: containing.end,
      };
      setRanges((current) =>
        current.flatMap((range) =>
          range.id === containing.id ? [{ ...range, end: frame }, added] : [range],
        ),
      );
      setSelectedIdState(added.id);
      setEdited(true);
      setOverflowAccepted(false);
    },
    [decisionPending, setRanges, source],
  );
  const mark = useCallback(() => {
    const clock = clockRef.current;
    if (!source || transportRef.current !== 'playing' || busyRef.current || !clock) return;
    const now = audioContextManager.getCurrentTime();
    if (now === null) return;
    splitAt(Math.min(source.audioBuffer.length - 1, previewFrameAtTime(clock, now)), true);
  }, [source, splitAt]);
  useEffect(() => {
    if (!isOpen) return;
    const key = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'm' ||
        !modalRef.current?.contains(document.activeElement) ||
        shouldIgnoreKeyboardKeyDown(event, { modalOwner: modalRef.current })
      )
        return;
      event.preventDefault();
      mark();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [isOpen, mark]);

  const hasChanges = edited || movedCount > 0 || Object.keys(unassignments).length > 0;
  const analyze = () => {
    if (!source || busyRef.current || decisionPending) return;
    if (hasChanges) {
      setConfirmAction('analyze');
      return;
    }
    stop();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    void runAnalysis(source, controller);
  };
  const reset = () => {
    if (!source || busyRef.current || decisionPending) return;
    if (hasChanges) {
      setConfirmAction('reset');
      return;
    }
    stop();
    acceptRanges([{ start: 0, end: source.audioBuffer.length }]);
  };
  const confirmReplacement = () => {
    if (!source || !confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    stop();
    if (action === 'reset') {
      acceptRanges([{ start: 0, end: source.audioBuffer.length }]);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    void runAnalysis(source, controller);
  };
  const commitDraft = (edge: 'start' | 'end', unit: 'seconds' | 'frames') => {
    if (!selected || !source || mutationsDisabled) return;
    const key = `${selected.id}-${edge}-${unit}`,
      draft = drafts[key];
    if (draft === undefined) return;
    const parsed = Number(draft.text),
      frame = unit === 'seconds' ? Math.round(parsed * source.audioBuffer.sampleRate) : parsed;
    if (
      draft.text !== draft.initialText &&
      draft.text.trim() &&
      Number.isFinite(frame) &&
      frame !== draft.frame
    )
      updateRange(selected.id, edge, frame);
    setDrafts((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };
  const rangeInput = (edge: 'start' | 'end', unit: 'seconds' | 'frames') => {
    if (!selected || !source) return null;
    const key = `${selected.id}-${edge}-${unit}`,
      frame = selected[edge],
      value =
        unit === 'seconds' ? (frame / source.audioBuffer.sampleRate).toFixed(3) : String(frame),
      edgeName = edge[0].toUpperCase() + edge.slice(1),
      label = `Sound ${selectedIndex + 1} ${edgeName}${unit === 'frames' ? ' frame' : ''}`;
    return (
      <label style={{ display: 'grid', gap: '.25rem' }}>
        {edgeName} {unit === 'seconds' ? '(seconds)' : 'frame'}
        <input
          aria-label={label}
          type="number"
          step={unit === 'seconds' ? 0.001 : 1}
          min="0"
          max={unit === 'seconds' ? source.audioBuffer.duration : source.audioBuffer.length}
          value={drafts[key]?.text ?? value}
          disabled={mutationsDisabled || transport === 'playing'}
          onFocus={() =>
            setDrafts((current) =>
              current[key]
                ? current
                : { ...current, [key]: { text: value, initialText: value, frame } },
            )
          }
          onChange={(event) =>
            setDrafts((current) => ({
              ...current,
              [key]: {
                text: event.target.value,
                initialText: current[key]?.initialText ?? value,
                frame: current[key]?.frame ?? frame,
              },
            }))
          }
          onBlur={() => commitDraft(edge, unit)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitDraft(edge, unit);
            }
          }}
          style={inputStyle}
        />
      </label>
    );
  };
  const startManualEditing = () => {
    if (!source) return;
    abortRef.current?.abort();
    editGenerationRef.current += 1;
    setBusyValue('');
    stop();
    if (!rangesRef.current.length) acceptRanges([{ start: 0, end: source.audioBuffer.length }]);
    setError('');
  };
  const addSound = () => {
    if (
      !source ||
      busyRef.current ||
      decisionPending ||
      transportRef.current !== 'stopped' ||
      ranges.length >= SLICE_LIMITS.sliceCount
    )
      return;
    const gaps = [
      { start: 0, end: ranges[0]?.start ?? source.audioBuffer.length },
      ...ranges.map((range, index) => ({
        start: range.end,
        end: ranges[index + 1]?.start ?? source.audioBuffer.length,
      })),
    ].filter((range) => range.end > range.start);
    const widest = gaps.sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    if (widest) {
      const added = { id: `sound-${++rangeSequenceRef.current}`, ...widest };
      setRanges((current) => [...current, added].sort((a, b) => a.start - b.start));
      setSelectedIdState(added.id);
    } else if (selected) splitAt(selected.start + Math.floor((selected.end - selected.start) / 2));
    setEdited(true);
    setOverflowAccepted(false);
  };
  const removeSelected = () => {
    if (!selected || busyRef.current || decisionPending || transportRef.current !== 'stopped')
      return;
    const remaining = ranges.filter((range) => range.id !== selected.id);
    const removedTarget = mapping[selected.id];
    setRanges(remaining);
    setMapping((current) => {
      const next = { ...current };
      delete next[selected.id];
      return next;
    });
    if (removedTarget !== undefined)
      setReplacementApprovals((current) => {
        const next = { ...current };
        delete next[removedTarget];
        return next;
      });
    setReplacement((current) => (current?.rangeId === selected.id ? null : current));
    setSelectedIdState(remaining[Math.min(selectedIndex, remaining.length - 1)]?.id ?? null);
    setEdited(true);
    setOverflowAccepted(false);
  };
  /** The sound on a pad, as long as nobody has agreed that a slice takes its place. */
  const soundToAskAbout = useCallback(
    (keyIndex: number) => {
      const sound = existingSamples[keyIndex];
      return sound?.isLoaded &&
        replacementApprovals[keyIndex] !== sound &&
        unassignments[keyIndex] !== sound
        ? sound
        : undefined;
    },
    [existingSamples, replacementApprovals, unassignments],
  );
  const stageAssignment = useCallback(
    (rangeId: string, keyIndex: number, approved = false) => {
      if (
        busyRef.current ||
        (decisionPending &&
          !(
            approved &&
            replacement?.rangeId === rangeId &&
            replacement.keyIndex === keyIndex &&
            !confirmAction
          )) ||
        !rangesRef.current.some((range) => range.id === rangeId) ||
        !Number.isInteger(keyIndex) ||
        keyIndex < 0 ||
        keyIndex >= 24
      )
        return;
      setDestination(keyIndex);
      // A sound that another slice replaces is exported to no pad any more.
      const blocked = replaceBlockedText(
        visibleSamples.map((sample, index) =>
          replacementApprovals[index] === sample ? undefined : sample,
        ),
        { padIndex: keyIndex },
      );
      if (blocked) {
        setError(blocked);
        return;
      }
      setError('');
      const oldTarget = mapping[rangeId],
        staged = Object.entries(mapping).find(([id, key]) => id !== rangeId && key === keyIndex);
      const occupied = existingSamples[keyIndex]?.isLoaded ? existingSamples[keyIndex] : null;
      const sound = soundToAskAbout(keyIndex);
      if ((staged && !approved) || (sound && !(approved && replacement?.sound === sound))) {
        setReplacement({ rangeId, keyIndex, stagedRangeId: staged?.[0], sound });
        return;
      }
      setMapping((current) => {
        const next = { ...current };
        for (const [id, key] of Object.entries(next))
          if (id !== rangeId && key === keyIndex) delete next[id];
        next[rangeId] = keyIndex;
        return next;
      });
      setReplacementApprovals((current) => {
        const next = { ...current };
        if (oldTarget !== undefined && oldTarget !== keyIndex) delete next[oldTarget];
        if (occupied) next[keyIndex] = occupied;
        return next;
      });
      if (staged) setSelectedIdState(rangeId);
      setReplacement(null);
      setOverflowAccepted(false);
      setError('');
    },
    [
      decisionPending,
      existingSamples,
      mapping,
      soundToAskAbout,
      replacement,
      replacementApprovals,
      confirmAction,
      visibleSamples,
    ],
  );
  const keepPad = () => {
    // A slice that was there first gives way to a sound that came later.
    if (replacement && mapping[replacement.rangeId] === replacement.keyIndex) {
      setMapping((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => id !== replacement.rangeId)),
      );
      // Nobody has agreed yet that this one is without a pad as well.
      setOverflowAccepted(false);
    }
    setReplacement(null);
  };
  const unassignPad = () => {
    if (mutationsDisabled) return;
    const occupied = existingSamples[destination]?.isLoaded ? existingSamples[destination] : null;
    if (!destinationRangeId && (!occupied || unassignments[destination])) return;
    setMapping((current) =>
      Object.fromEntries(Object.entries(current).filter(([, key]) => key !== destination)),
    );
    setReplacementApprovals((current) => {
      const next = { ...current };
      delete next[destination];
      return next;
    });
    if (occupied && !destinationRangeId)
      setUnassignments((current) => ({ ...current, [destination]: occupied }));
    setReplacement(null);
    setOverflowAccepted(false);
    setError('');
  };
  const fillFreePads = () => {
    if (mutationsDisabled) return;
    setMapping((current) => {
      const next = { ...current },
        open = [...openPads];
      for (const { id } of ranges)
        if (next[id] === undefined && open.length) next[id] = open.shift()!;
      return next;
    });
    setReplacement(null);
    setOverflowAccepted(false);
  };
  const apply = async () => {
    if (
      !source ||
      !ranges.length ||
      busyRef.current ||
      decisionPending ||
      (overflowCount > 0 && !overflowAccepted)
    )
      return;
    const late = ranges.find(({ id }) => mapping[id] !== undefined && soundToAskAbout(mapping[id]));
    if (late) {
      const keyIndex = mapping[late.id];
      setReplacement({ rangeId: late.id, keyIndex, sound: soundToAskAbout(keyIndex) });
      return;
    }
    abortRef.current?.abort();
    editGenerationRef.current += 1;
    stop();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyValue(PREPARING);
    setProgress(0);
    setError('');
    const draftRanges = ranges.map(({ start, end }) => ({ start, end })),
      explicitMapping = ranges.map((range) => mapping[range.id] ?? null),
      approvals = Object.values(mapping).flatMap((key) => {
        const sample = replacementApprovals[key];
        return sample && existingSamples[key] === sample ? [{ targetKeyIndex: key, sample }] : [];
      }),
      unassignmentApprovals = Object.entries(unassignments)
        .filter(([key]) => !Object.values(mapping).includes(Number(key)))
        .map(([key, sample]) => ({ targetKeyIndex: Number(key), sample }));
    for (const key of Object.values(mapping)) {
      if (
        unassignments[key] &&
        existingSamples[key] === unassignments[key] &&
        !approvals.some((approval) => approval.targetKeyIndex === key)
      )
        approvals.push({ targetKeyIndex: key, sample: unassignments[key] });
    }
    try {
      const prepared = await prepareApplication({
        source,
        ranges: draftRanges,
        mapping: explicitMapping,
        replacementApprovals: approvals,
        unassignmentApprovals,
        existingSamples,
        projectAssets,
        signal: controller.signal,
        onProgress: setProgress,
      });
      if (controller.signal.aborted || !openRef.current) return;
      const operationId = crypto.randomUUID();
      pendingCommitRef.current = operationId;
      setBusyValue('Adding sounds...');
      onApply(operationId, { ...prepared, projectGeneration: cutFor.current });
    } catch (reason) {
      if ((reason as Error).name !== 'AbortError')
        setError(reason instanceof Error ? reason.message : 'Could not add sounds');
    } finally {
      if (!controller.signal.aborted && openRef.current && !pendingCommitRef.current)
        setBusyValue('');
    }
  };
  const cancel = () => {
    abortRef.current?.abort();
    editGenerationRef.current += 1;
    pendingCommitRef.current = null;
    setCloseConfirm(false);
    stop();
    onClose();
  };
  // Selection, playback and scrolling never count; the first analyzed draft is not a change either.
  const boundariesChanged = initialAnalysisRef.current
    ? JSON.stringify(ranges.map(({ start, end }) => ({ start, end }))) !==
      JSON.stringify(initialAnalysisRef.current.ranges)
    : edited;
  const draftChanges = [
    boundariesChanged || Object.values(drafts).some((draft) => draft.text !== draft.initialText)
      ? 'sound boundaries or the list of sounds'
      : '',
    movedCount > 0 ? `${movedCount} pad ${movedCount === 1 ? 'assignment' : 'assignments'}` : '',
    Object.keys(unassignments).length > 0
      ? `${Object.keys(unassignments).length} pad ${Object.keys(unassignments).length === 1 ? 'unassignment' : 'unassignments'}`
      : '',
    sensitivity !== detectionBaseline.sensitivity || spacingMs !== detectionBaseline.spacingMs
      ? 'detection settings'
      : '',
  ].filter(Boolean);
  // Cancel, the backdrop and Escape all arrive here. A changed draft is kept until the user chooses to discard it.
  const requestClose = () => {
    if (closeConfirm) return;
    // Once sounds have been sent to the project the commit result owns closing; keep the existing immediate cancel.
    if (!source || !draftChanges.length || pendingCommitRef.current) {
      cancel();
      return;
    }
    if (busy === PREPARING) {
      abortRef.current?.abort();
      editGenerationRef.current += 1;
      setBusyValue('');
    }
    closeReturnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stop();
    setCloseConfirm(true);
  };
  const keepEditing = () => {
    setCloseConfirm(false);
    requestAnimationFrame(() => {
      const target = closeReturnFocusRef.current;
      if (target?.isConnected) target.focus();
      else modalRef.current?.focus();
    });
  };
  useOwnedDialog({
    active: isOpen && !awaitingConsent,
    dialogRef: modalRef,
    onClose: () => {
      if (closeConfirm) keepEditing();
      else requestClose();
    },
    focusAfter,
  });
  if (!isOpen) return null;

  return (
    <div
      ref={modalRef}
      data-workspace-modal="slice"
      role="dialog"
      aria-modal="true"
      aria-label="slice audio"
      tabIndex={-1}
      className="studio-slicer-overlay"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      {consentDialog}
      <div className="studio-slicer-shell">
        <header className="studio-slicer-header">
          <h3>Turn a loop into drum sounds</h3>
          {source &&
            resampledImportNotice({
              originalSampleRate: source.metadata.sourceSampleRate,
              audioBuffer: source.audioBuffer,
              resampled: source.metadata.resampled,
            }) && (
              <p role="status">
                {resampledImportNotice({
                  originalSampleRate: source.metadata.sourceSampleRate,
                  audioBuffer: source.audioBuffer,
                  resampled: source.metadata.resampled,
                })}
              </p>
            )}
          <p>
            Each sound gets a free pad by itself. Listen, change what you like, then add them to
            your kit.
          </p>
        </header>
        <main className="studio-slicer-body" aria-label="Slicing controls" tabIndex={0}>
          {busy && (
            <div role="status">
              <p>
                {busy} {Math.round(progress * 100)}%
              </p>
              <progress value={progress} max={1} />
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {source && (
            <>
              <section className="studio-slicer-group" aria-labelledby="slice-make-heading">
                <h4 id="slice-make-heading">
                  <span aria-hidden="true">1</span> Make slices
                </h4>
                <p className="studio-slicer-source">
                  <strong>{source.file.name}</strong> · {source.audioBuffer.duration.toFixed(2)}{' '}
                  seconds · {ranges.length} sounds
                </p>
                <canvas
                  ref={overviewRef}
                  aria-label="Loop overview"
                  className="studio-slicer-overview"
                />
                <div className="studio-slicer-actions">
                  <button
                    type="button"
                    onClick={() =>
                      void playRange({ start: 0, end: source.audioBuffer.length }, true)
                    }
                    disabled={mutationsDisabled || transport === 'playing'}
                    style={buttonStyle}
                  >
                    Play source
                  </button>
                  <button
                    type="button"
                    onClick={stop}
                    disabled={Boolean(busy) || transport === 'stopped'}
                    style={buttonStyle}
                  >
                    Stop source
                  </button>
                  <button
                    type="button"
                    onClick={mark}
                    disabled={mutationsDisabled || transport !== 'playing' || !clockRef.current}
                    style={buttonStyle}
                  >
                    Mark split (M)
                  </button>
                </div>
                {busy === 'Finding sounds...' && (
                  <div className="studio-slicer-actions">
                    <button type="button" onClick={startManualEditing} style={buttonStyle}>
                      Start manual editing
                    </button>
                  </div>
                )}
              </section>
              <section className="studio-slicer-group" aria-labelledby="slice-edit-heading">
                <h4 id="slice-edit-heading">
                  <span aria-hidden="true">2</span> Edit and listen
                </h4>
                <p>
                  Click a numbered sound to hear it, or drag it directly onto a pad below. Replacing
                  a loaded pad keeps its old sound with the sounds without a pad.
                </p>

                <div className="studio-slicer-actions">
                  <button
                    type="button"
                    onClick={addSound}
                    disabled={
                      mutationsDisabled ||
                      transport === 'playing' ||
                      ranges.length >= SLICE_LIMITS.sliceCount
                    }
                    style={buttonStyle}
                  >
                    Add sound
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      selected &&
                      splitAt(selected.start + Math.floor((selected.end - selected.start) / 2))
                    }
                    disabled={
                      !selected ||
                      mutationsDisabled ||
                      transport === 'playing' ||
                      selected.end - selected.start < 2 ||
                      ranges.length >= SLICE_LIMITS.sliceCount
                    }
                    style={buttonStyle}
                  >
                    Split sound
                  </button>
                  <button
                    type="button"
                    onClick={removeSelected}
                    disabled={!selected || mutationsDisabled || transport === 'playing'}
                    style={buttonStyle}
                  >
                    Delete sound
                  </button>
                </div>
                {selected && (
                  <section aria-label={`Sound ${selectedIndex + 1} editor`}>
                    <div className="studio-slicer-fields">
                      <button
                        type="button"
                        onClick={() => void playRange(selected)}
                        disabled={mutationsDisabled || transport === 'playing'}
                        style={buttonStyle}
                      >
                        Play sound
                      </button>
                      <button
                        type="button"
                        onClick={stop}
                        disabled={Boolean(busy) || transport === 'stopped'}
                        style={buttonStyle}
                      >
                        Stop
                      </button>
                    </div>
                    <div className="studio-slicer-selection">
                      <strong aria-live="polite">
                        Sound {ranges.length ? selectedIndex + 1 : 0} of {ranges.length}
                      </strong>
                      <div className="studio-slicer-actions">
                        <button
                          type="button"
                          aria-label="Previous sound"
                          disabled={mutationsDisabled || !selected || selectedIndex === 0}
                          onClick={() => selectSound(ranges[selectedIndex - 1].id)}
                          style={buttonStyle}
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          aria-label="Next sound"
                          disabled={
                            mutationsDisabled || !selected || selectedIndex === ranges.length - 1
                          }
                          onClick={() => selectSound(ranges[selectedIndex + 1].id)}
                          style={buttonStyle}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                    <canvas
                      ref={selectedCanvasRef}
                      aria-label={`Sound ${selectedIndex + 1} waveform`}
                      aria-disabled={mutationsDisabled || transport === 'playing'}
                      onPointerDown={onSelectedPointerDown}
                      className="studio-slicer-waveform"
                    />
                    <div
                      className="studio-slicer-sounds"
                      role="region"
                      aria-label="Sound selection"
                    >
                      {ranges.map((range, index) => (
                        <button
                          key={range.id}
                          type="button"
                          disabled={mutationsDisabled}
                          draggable={!mutationsDisabled}
                          onDragStart={(event) => {
                            if (mutationsDisabled) {
                              event.preventDefault();
                              return;
                            }
                            event.dataTransfer.setData(SLICE_DRAG_TYPE, range.id);
                            event.dataTransfer.effectAllowed = 'move';
                          }}
                          aria-label={`Select sound ${index + 1}`}
                          title={`Select and play sound ${index + 1}${mapping[range.id] !== undefined ? `, assigned to pad ${mapping[range.id] + 1}` : ', without a pad'}`}
                          aria-pressed={range.id === selectedId}
                          onClick={() => auditionSound(range)}
                          style={{
                            ...buttonStyle,
                            minWidth: '44px',
                            padding: '.45rem',
                            background: range.id === selectedId ? colors.action : colors.alt,
                            color:
                              range.id === selectedId ? 'var(--studio-accent-text)' : colors.text,
                          }}
                        >
                          {index + 1}
                          {mapping[range.id] !== undefined ? (
                            <small style={{ display: 'block' }}>Pad {mapping[range.id] + 1}</small>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                {!selected && <p role="status">Sound 0 of 0. Use Add sound to create a slice.</p>}
              </section>
              <section className="studio-slicer-group" aria-labelledby="slice-assign-heading">
                <h4 id="slice-assign-heading">
                  <span aria-hidden="true">3</span> Assign to pads
                </h4>

                <SliceKeyboardMapping
                  existingSamples={visibleSamples}
                  ranges={ranges}
                  mapping={mapping}
                  disabled={mutationsDisabled}
                  onAssign={stageAssignment}
                  selectedKey={destination}
                  onSelect={setDestination}
                  onPreview={(id) => {
                    const range = rangesRef.current.find((item) => item.id === id);
                    if (range) auditionSound(range);
                  }}
                />
                <div className="studio-slicer-fields">
                  <label>
                    Destination{' '}
                    <select
                      aria-label="Destination pad"
                      value={destination}
                      onChange={(event) => setDestination(Number(event.target.value))}
                      disabled={mutationsDisabled}
                      style={{ minHeight: '44px', maxWidth: '100%', minWidth: 0 }}
                    >
                      {SLICE_PAD_GROUPS.flatMap((group) => [...group.lower, ...group.upper])
                        .sort((a, b) => a.index - b.index)
                        .map((key) => (
                          <option key={key.index} value={key.index}>
                            {key.label} (Pad {key.index + 1})
                            {` - ${slicePadText(key.index, visibleSamples, ranges, mapping)}`}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={!selected || mutationsDisabled}
                    onClick={() => selectedId && stageAssignment(selectedId, destination)}
                    style={buttonStyle}
                  >
                    Assign selected sound
                  </button>
                  <button
                    type="button"
                    disabled={
                      mutationsDisabled ||
                      (!destinationRangeId && !visibleSamples[destination]?.isLoaded)
                    }
                    onClick={unassignPad}
                    style={buttonStyle}
                  >
                    Unassign pad sound
                  </button>
                  {overflowCount > 0 && openPads.length > 0 && (
                    <button
                      type="button"
                      disabled={mutationsDisabled}
                      onClick={fillFreePads}
                      style={buttonStyle}
                    >
                      Fill free pads
                    </button>
                  )}
                </div>
                {replacement && (
                  <div role="alert" className="studio-slicer-confirmation">
                    <p>
                      {replacement.stagedRangeId &&
                        `Sound ${ranges.findIndex((range) => range.id === replacement.stagedRangeId) + 1} is already assigned to Pad ${replacement.keyIndex + 1}. `}
                      {replacement.sound &&
                        `Pad ${replacement.keyIndex + 1} contains ${replacement.sound.name}. `}
                      Replace it and preserve the existing sound without a pad?
                    </p>
                    <div className="studio-slicer-actions">
                      <button
                        type="button"
                        disabled={Boolean(busy) || confirmAction !== null}
                        onKeyDown={ignoreHeldEnter}
                        onClick={() =>
                          stageAssignment(replacement.rangeId, replacement.keyIndex, true)
                        }
                        style={buttonStyle}
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busy) || confirmAction !== null}
                        ref={keepButton}
                        onKeyDown={ignoreHeldEnter}
                        onClick={keepPad}
                        style={buttonStyle}
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                )}
                <p role="status">
                  {assignedCount} {assignedCount === 1 ? 'sound is' : 'sounds are'} assigned.{' '}
                  {overflowCount > 0 &&
                    `${overflowCount} ${overflowCount === 1 ? 'remains' : 'remain'} without a pad. `}
                  The original loop is preserved.{' '}
                  {Object.keys(unassignments).length > 0
                    ? `${Object.keys(unassignments).length} existing pad sound(s) will be kept without a pad when you add sounds to the kit.`
                    : null}
                </p>
                {overflowCount > 0 && (
                  <label className="studio-slicer-overflow">
                    <input
                      type="checkbox"
                      checked={overflowAccepted}
                      disabled={mutationsDisabled}
                      onChange={(event) => setOverflowAccepted(event.target.checked)}
                    />
                    I understand that {overflowCount} {overflowCount === 1 ? 'sound' : 'sounds'}{' '}
                    will be added without a pad.
                  </label>
                )}
                {longCount > 0 && (
                  <p role="alert">
                    {longCount} output {longCount === 1 ? 'region is' : 'regions are'} longer than
                    20 seconds. Device export preflight will require handling before download.
                  </p>
                )}
                <p>Overlapping or mixed instruments cannot be separated into individual sounds.</p>
              </section>
              <AdvancedSection
                changed={
                  Number(sensitivity !== DETECTION.sensitivity) +
                  Number(spacingMs !== DETECTION.spacingMs)
                }
              >
                <div className="studio-slicer-fields">
                  <label>
                    Detection sensitivity{' '}
                    <input
                      aria-label="Detection sensitivity"
                      type="range"
                      min="0"
                      max="100"
                      value={sensitivity * 100}
                      disabled={mutationsDisabled}
                      onChange={(event) => setSensitivity(Number(event.target.value) / 100)}
                    />
                  </label>
                  <label>
                    Minimum spacing (ms){' '}
                    <input
                      aria-label="Minimum spacing milliseconds"
                      type="number"
                      min="1"
                      max="5000"
                      value={spacingMs}
                      disabled={mutationsDisabled}
                      onChange={(event) =>
                        setSpacingMs(Math.max(1, Number(event.target.value) || 1))
                      }
                      style={inputStyle}
                    />
                  </label>
                </div>
                <div className="studio-slicer-actions">
                  <button
                    type="button"
                    onClick={analyze}
                    disabled={mutationsDisabled}
                    style={buttonStyle}
                  >
                    Detect sounds again
                  </button>
                  <button
                    type="button"
                    onClick={reset}
                    disabled={mutationsDisabled}
                    style={buttonStyle}
                  >
                    Reset to full source
                  </button>
                </div>
                {confirmAction && (
                  <div role="alert" className="studio-slicer-confirmation">
                    <p>
                      {confirmAction === 'analyze' ? 'Detecting again' : 'Resetting'} will replace
                      your boundary edits and assignments. Choose before continuing.
                    </p>
                    <div className="studio-slicer-actions">
                      <button type="button" onClick={confirmReplacement} style={buttonStyle}>
                        Replace edits
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAction(null)}
                        style={buttonStyle}
                      >
                        Keep edits
                      </button>
                    </div>
                  </div>
                )}
                {selected && (
                  <div className="studio-slicer-fields">
                    {rangeInput('start', 'seconds')}
                    {rangeInput('end', 'seconds')}
                    {rangeInput('start', 'frames')}
                    {rangeInput('end', 'frames')}
                  </div>
                )}
              </AdvancedSection>
            </>
          )}
        </main>
        <footer className="studio-slicer-footer">
          {closeConfirm ? (
            <div
              role="alert"
              className="studio-slicer-confirmation"
              style={{ flex: '1 1 100%', minWidth: 0, marginTop: 0 }}
            >
              <p>
                <strong>Discard your slicing changes?</strong> You changed{' '}
                {draftChanges.length ? draftChanges.join(', ') : 'this draft'}. Closing now discards
                this draft. Your kit and the original audio stay as they are either way.
              </p>
              <div className="studio-slicer-actions">
                <button
                  type="button"
                  ref={focusKeepEditing}
                  onClick={keepEditing}
                  style={buttonStyle}
                >
                  Keep editing
                </button>
                <button type="button" onClick={cancel} style={buttonStyle}>
                  Discard changes and close
                </button>
              </div>
            </div>
          ) : (
            <>
              <button type="button" onClick={requestClose} style={buttonStyle}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void apply()}
                disabled={
                  !source ||
                  !ranges.length ||
                  mutationsDisabled ||
                  (overflowCount > 0 && !overflowAccepted)
                }
                style={{
                  ...buttonStyle,
                  background: colors.action,
                  color: 'var(--studio-accent-text)',
                }}
              >
                Add sounds to kit
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
