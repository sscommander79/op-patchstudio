import { audioContextManager } from '../../utils/audioContext';
import { useCallback, useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import captureWorkletUrl from '../../audio/recording/captureProcessor.ts?worker&url';
import { CaptureSession } from '../../audio/recording/captureSession';
import { closeContext } from '../../audio/recording/closeContext';
import {
  STEM_LIMITS,
  StemCaptureEngine,
  estimatedStemBytes,
  stemDuration,
  validateStemSettings,
  type StemCapture,
  type StemResult,
  type StemSettings,
} from '../../audio/recording/stemCapture';
import {
  listStemAudioInputs,
  requestStemMidiAccess,
  stemBrowserSupport,
  type StemMidiAccess,
  type StemMidiOutput,
} from '../../audio/recording/stemBrowser';
import { audioBufferToWav } from '../../utils/wavExport';
import { useOwnedDialog } from '../../hooks/useOwnedDialog';
import { midiRoutes, type RouteLease } from '../../midi/routeLease';
import { RecorderReservation, type EndUse } from '../../audio/recording/recordingLease';
import { openAdvanced } from '../../utils/openAdvanced';
import { AdvancedSection } from './AdvancedSection';

export interface ReviewedStem extends StemResult {
  name: string;
}
interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSlice: (file: File) => void;
}

const button: React.CSSProperties = {
  minHeight: 44,
  padding: '.55rem .8rem',
  border: '1px solid var(--color-border-medium, #888)',
  borderRadius: 4,
  background: 'var(--color-bg-primary, #fff)',
  color: 'inherit',
};
const box: React.CSSProperties = {
  border: '1px solid var(--color-border-medium, #888)',
  borderRadius: 6,
  padding: '1rem',
};
const DEFAULT_INPUT = '__default-audio-input__';
const TRACKS = Array.from({ length: STEM_LIMITS.tracks }, (_, index) => index + 1);
const STANDARD = { tail: 1, settle: 250, latency: 0 };
/** The fields behind Advanced that can stop a recording, each with its least value. */
const LEAST: Array<[label: string, least: Partial<StemSettings>]> = [
  ['Mute settling ms', { settleMs: 250 }],
  ['Tail seconds', { tailSeconds: 0 }],
  ['Input latency adjustment ms', { latencyMs: 0 }],
];

/** Why these settings cannot be recorded, or nothing. */
const problemOf = (settings: StemSettings) => {
  try {
    validateStemSettings(settings);
    return '';
  } catch (reason) {
    return reason instanceof Error ? reason.message : String(reason);
  }
};

interface CleanupBarrier {
  track: <T>(operation: Promise<T>) => Promise<T>;
  wait: () => Promise<void>;
}
function createCleanupBarrier(): CleanupBarrier {
  const pending = new Set<Promise<unknown>>();
  return {
    track: <T,>(operation: Promise<T>) => {
      const tracked = operation.finally(() => pending.delete(tracked));
      pending.add(tracked);
      return tracked;
    },
    wait: async () => {
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
}
function joinStemCaptureCleanup(capture: StemCapture, barrier: CleanupBarrier): StemCapture {
  let stopping: Promise<void> | undefined;
  let disposing: Promise<void> | undefined;
  return {
    enableInput: (deviceId) => capture.enableInput(deviceId),
    start: () => capture.start(),
    stop: () => (stopping ??= barrier.track(capture.stop())),
    dispose: () => (disposing ??= barrier.track(capture.dispose())),
    clockSnapshot: () => capture.clockSnapshot(),
  };
}

const safeName = (value: string, fallback: string) => {
  const clean = value
    .trim()
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return clean || fallback;
};

export function StemRecordingModal({ isOpen, onClose, onSlice }: Props) {
  const support = stemBrowserSupport();
  const dialogRef = useRef<HTMLElement>(null);
  const engineRef = useRef<StemCaptureEngine | undefined>(undefined);
  const runLockRef = useRef(false);
  const [reservation] = useState(() => new RecorderReservation('tracks'));
  const stopOperationRef = useRef<Promise<void> | undefined>(undefined);
  const cleanupBarrierRef = useRef<CleanupBarrier | undefined>(undefined);
  const runTokenRef = useRef(0);
  const lifecycleRef = useRef(0);
  const midiRequestRef = useRef(0);
  const midiSubscriptionRef = useRef<
    { access: StemMidiAccess; listener: (event: Event) => void } | undefined
  >(undefined);
  const outputRef = useRef<StemMidiOutput | undefined>(undefined);
  /** What Review plays through, from before it is ready until it is given back. */
  const previewRef = useRef<{ context: AudioContext; source?: AudioBufferSourceNode } | undefined>(
    undefined,
  );
  const previewTokenRef = useRef(0);
  const busyRef = useRef(false);
  const audioPendingRef = useRef(false);
  const midiPendingRef = useRef(false);
  const operationTokenRef = useRef(0);
  const takesRef = useRef<ReviewedStem[]>([]);

  const [inputs, setInputs] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [inputId, setInputId] = useState('');
  const [outputs, setOutputs] = useState<StemMidiOutput[]>([]);
  const [outputId, setOutputId] = useState('');
  const [tracks, setTracks] = useState([1]);
  const [names, setNames] = useState<Record<number, string>>({});
  const [bpm, setBpm] = useState(120);
  const [bars, setBars] = useState(4);
  const [tail, setTail] = useState(STANDARD.tail);
  const [settle, setSettle] = useState(STANDARD.settle);
  const [latency, setLatency] = useState(STANDARD.latency);
  const [acknowledged, setAcknowledged] = useState(false);
  const [takes, setTakesState] = useState<ReviewedStem[]>([]);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioPending, setAudioPending] = useState(false);
  const [midiPending, setMidiPending] = useState(false);
  const [status, setStatus] = useState('Connect audio and MIDI to begin.');
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [playing, setPlaying] = useState<number>();

  const setTakes = useCallback((update: (current: ReviewedStem[]) => ReviewedStem[]) => {
    const next = update(takesRef.current);
    takesRef.current = next;
    setTakesState(next);
  }, []);

  const settings: StemSettings = {
    tracks,
    bpm,
    bars,
    tailSeconds: tail,
    settleMs: settle,
    latencyMs: latency,
  };
  const validation = problemOf(settings);
  /** The field behind Advanced that is the reason. A field in view explains itself. */
  const stopper = LEAST.find(
    ([, least]) => problemOf({ ...settings, ...least }) !== validation,
  )?.[0];
  const changed =
    Object.entries(names).filter(([track, name]) => name && name !== `Track ${track}`).length +
    [tail !== STANDARD.tail, settle !== STANDARD.settle, latency !== STANDARD.latency].filter(
      Boolean,
    ).length;

  const detachMidi = useCallback(() => {
    const subscription = midiSubscriptionRef.current;
    midiSubscriptionRef.current = undefined;
    subscription?.access.removeEventListener('statechange', subscription.listener);
  }, []);

  /** Takes Stop playback away. A focus on it goes to Play of its row, or to the row while Play waits. */
  const endPlaying = useCallback(() => {
    const row = document.activeElement
      ?.closest('[data-stop-playback]')
      ?.closest<HTMLElement>('[role="group"]');
    (row?.querySelector<HTMLElement>('button:enabled:not([data-stop-playback])') ?? row)?.focus();
    setPlaying(undefined);
  }, []);

  const stopPreview = useCallback(async () => {
    previewTokenRef.current += 1;
    const owned = previewRef.current;
    previewRef.current = undefined;
    endPlaying();
    if (!owned) return;
    if (owned.source) owned.source.onended = null;
    try {
      owned.source?.stop();
    } catch {
      /* not started, or already ended */
    }
    owned.source?.disconnect();
    await closeContext(owned.context);
  }, [endPlaying]);

  const stop = useCallback(async () => {
    if (stopOperationRef.current) return stopOperationRef.current;
    const token = ++runTokenRef.current;
    const engine = engineRef.current;
    if (!engine) {
      runLockRef.current = false;
      setRunning(false);
      return;
    }
    const barrier = cleanupBarrierRef.current;
    const operation = (async () => {
      setStatus('Stopping recording and resetting owned MIDI state...');
      await engine.cancel();
      await barrier?.wait();
      if (engineRef.current === engine) engineRef.current = undefined;
      outputRef.current = undefined;
      if (token === runTokenRef.current) {
        runLockRef.current = false;
        setRunning(false);
        setStatus('Stopped. Reviewed recordings were kept.');
      }
    })();
    stopOperationRef.current = operation;
    try {
      await operation;
    } finally {
      if (stopOperationRef.current === operation) stopOperationRef.current = undefined;
    }
  }, []);

  const close = useCallback(() => {
    lifecycleRef.current += 1;
    midiRequestRef.current += 1;
    operationTokenRef.current += 1;
    setConfirmDiscard(false);
    detachMidi();
    outputRef.current = undefined;
    setOutputs([]);
    setAudioPending(false);
    setMidiPending(false);
    audioPendingRef.current = false;
    midiPendingRef.current = false;
    busyRef.current = false;
    setBusy(false);
    setTakes(() => []);
    void stop();
    void stopPreview();
    onClose();
  }, [detachMidi, onClose, setTakes, stop, stopPreview]);

  const requestClose = useCallback(() => {
    if (running || runLockRef.current) {
      void stop();
      return;
    }
    if (takesRef.current.length) {
      setConfirmDiscard(true);
      return;
    }
    close();
  }, [close, running, stop]);

  useOwnedDialog({ active: isOpen && !confirmDiscard, dialogRef, onClose: requestClose });

  const refreshAudio = useCallback(async () => {
    const lifecycle = lifecycleRef.current;
    try {
      const found = await listStemAudioInputs();
      if (lifecycle === lifecycleRef.current) setInputs(found);
    } catch {
      if (lifecycle === lifecycleRef.current) {
        setError(
          'Audio inputs could not be listed. Check browser permission and reconnect the device.',
        );
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    lifecycleRef.current += 1;
    setError('');
    setStatus('Connect audio and MIDI to begin.');
    void refreshAudio();
    const changed = () => {
      void refreshAudio();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', changed);
    return () => {
      lifecycleRef.current += 1;
      midiRequestRef.current += 1;
      operationTokenRef.current += 1;
      navigator.mediaDevices?.removeEventListener?.('devicechange', changed);
      detachMidi();
      outputRef.current = undefined;
      busyRef.current = false;
      audioPendingRef.current = false;
      midiPendingRef.current = false;
      void stop();
      void stopPreview();
    };
  }, [detachMidi, isOpen, refreshAudio, stop, stopPreview]);

  useEffect(() => {
    if (!isOpen) return;
    const visibility = () => {
      if (!document.hidden || !runLockRef.current) return;
      void stop();
      setError(
        'Track recording stopped because the page was hidden. Reviewed recordings were kept.',
      );
    };
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, [isOpen, stop]);

  if (!isOpen) return null;

  const enableAudio = async () => {
    if (audioPendingRef.current || running) return;
    if (!support.secure || !support.audio || !support.worklet) {
      setError(
        'Track recording needs Chrome or Edge on HTTPS with Web Audio and AudioWorklet support. You can import existing WAV files instead.',
      );
      return;
    }
    const lifecycle = lifecycleRef.current;
    audioPendingRef.current = true;
    setAudioPending(true);
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      if (lifecycle !== lifecycleRef.current) return;
      await refreshAudio();
      if (lifecycle === lifecycleRef.current)
        setStatus('Audio permission enabled. Choose the OP-XY audio input.');
    } catch {
      if (lifecycle === lifecycleRef.current) {
        setError(
          'Audio permission was refused or no input is available. Allow microphone access, then retry.',
        );
      }
    } finally {
      if (lifecycle === lifecycleRef.current) {
        audioPendingRef.current = false;
        setAudioPending(false);
      }
    }
  };

  const enableMidi = async () => {
    if (midiPendingRef.current || running) return;
    const lifecycle = lifecycleRef.current;
    const request = ++midiRequestRef.current;
    midiPendingRef.current = true;
    setMidiPending(true);
    setError('');
    try {
      const access = await requestStemMidiAccess();
      if (lifecycle !== lifecycleRef.current || request !== midiRequestRef.current) return;
      const changed = () => {
        if (lifecycle !== lifecycleRef.current || midiSubscriptionRef.current?.access !== access)
          return;
        const found = [...access.outputs.values()].filter((item) => item.state === 'connected');
        setOutputs(found);
        if (outputRef.current && !found.some((item) => item.id === outputRef.current?.id)) {
          setError(
            'MIDI output disconnected. On the OP-XY, stop transport and unmute tracks 1–8 manually if needed.',
          );
          engineRef.current?.outputDisconnected();
        }
      };
      detachMidi();
      midiSubscriptionRef.current = { access, listener: changed };
      access.addEventListener('statechange', changed);
      changed();
      setStatus('MIDI enabled. Choose the output connected to the OP-XY.');
    } catch {
      if (lifecycle === lifecycleRef.current && request === midiRequestRef.current) {
        setError(
          'MIDI permission was refused or Web MIDI is unavailable. Use Chrome or Edge on HTTPS, allow MIDI, then retry.',
        );
      }
    } finally {
      if (lifecycle === lifecycleRef.current && request === midiRequestRef.current) {
        midiPendingRef.current = false;
        setMidiPending(false);
      }
    }
  };

  const run = async (onlyTrack?: number) => {
    if (runLockRef.current || busyRef.current) return;
    runLockRef.current = true;
    const token = ++runTokenRef.current;
    setRunning(true);
    let failed = false;
    let lease: RouteLease | undefined;
    let endUse: EndUse | undefined;
    let barrier: CleanupBarrier | undefined;

    try {
      const output = outputs.find((item) => item.id === outputId);
      if (!acknowledged)
        throw new Error('Acknowledge the transport and mute recovery notice before recording.');
      if (!inputId) throw new Error('Choose the exact audio input connected to the OP-XY.');
      if (!output) throw new Error('Choose a connected MIDI output.');
      const runTracks = onlyTrack === undefined ? tracks : [onlyTrack];
      const runSettings = { ...settings, tracks: runTracks };
      validateStemSettings(runSettings);

      await stopPreview();
      if (token !== runTokenRef.current) return;
      if (output.state !== 'connected') throw new Error('Choose a connected MIDI output.');
      endUse = reservation.use();
      lease = midiRoutes.acquire(output.id, 'stem-capture');
      if (!lease) throw new Error('This MIDI output is busy with automatic sampling.');
      barrier = createCleanupBarrier();
      cleanupBarrierRef.current = barrier;
      setError('');
      outputRef.current = output;
      const engine = new StemCaptureEngine({
        midi: {
          isConnected: () => output.state === 'connected',
          send: (bytes, time) => output.send(bytes, time),
          clear: () => output.clear(),
        },
        retainedUsage: () => ({
          count: takesRef.current.length,
          tracks: takesRef.current.map((take) => take.track),
          bytes: takesRef.current.reduce(
            (sum, take) => sum + take.take.frames * take.take.channels * 4,
            0,
          ),
        }),
        createCapture: (callbacks) =>
          joinStemCaptureCleanup(
            new CaptureSession({
              mediaDevices: navigator.mediaDevices,
              workletUrl: captureWorkletUrl,
              createContext: (rate) =>
                audioContextManager.createContext(rate ? { sampleRate: rate } : undefined),
              createWorkletNode: (context, options) =>
                new AudioWorkletNode(context, 'op-patchstudio-capture', options),
              capture: { mode: 'manual', preRollSeconds: 0, maxSeconds: 20 },
              getRetainedUsage: () => ({
                count: takesRef.current.length,
                bytes: takesRef.current.reduce(
                  (sum, take) => sum + take.take.frames * take.take.channels * 8 + 24,
                  0,
                ),
              }),
              ...callbacks,
            }),
            barrier!,
          ),
        onResult: (result) => {
          if (token !== runTokenRef.current) return;
          setTakes((current) => {
            const reviewed = { ...result, name: names[result.track] || `Track ${result.track}` };
            const index = current.findIndex((item) => item.track === result.track);
            if (index < 0) return [...current, reviewed].sort((a, b) => a.track - b.track);
            const next = [...current];
            next[index] = reviewed;
            return next;
          });
        },
        onProgress: (done, total, track, seconds) => {
          if (token === runTokenRef.current) {
            setStatus(
              `Recorded track ${track}. ${done} of ${total} complete, ${seconds.toFixed(1)} seconds each.`,
            );
          }
        },
        onError: (message) => {
          failed = true;
          if (token === runTokenRef.current) setError(message);
        },
      });
      engineRef.current = engine;
      setStatus(
        `Recording ${runTracks.length} track${runTracks.length === 1 ? '' : 's'} separately in real time...`,
      );
      await engine.run(runSettings, inputId === DEFAULT_INPUT ? '' : inputId, onlyTrack);
    } catch (reason) {
      failed = true;
      if (token === runTokenRef.current) {
        setError(reason instanceof Error ? reason.message : 'Recording could not start.');
      }
    } finally {
      await barrier?.wait();
      lease?.release();
      endUse?.();
      if (cleanupBarrierRef.current === barrier) cleanupBarrierRef.current = undefined;
      const engine = engineRef.current;
      if (token === runTokenRef.current) {
        if (engine) engineRef.current = undefined;
        outputRef.current = undefined;
        runLockRef.current = false;
        setRunning(false);
        const kept = takesRef.current.length;
        setStatus(
          failed
            ? `The recording did not ${engine ? 'finish' : 'start'}.${kept ? ` ${kept} track${kept === 1 ? ' is' : 's are'} in Review.` : ''}`
            : 'Recording complete. Listen for bleed, level, and timing before download.',
        );
      }
    }
  };

  /** Belongs to this one press: whatever stops the sound, or plays another, also ends the wait for it. */
  const play = async (take: ReviewedStem) => {
    const stopped = stopPreview(),
      token = previewTokenRef.current,
      isOver = () => token !== previewTokenRef.current;
    setPlaying(take.track);
    try {
      await stopped;
      if (isOver()) return;
      const context = audioContextManager.createContext({ sampleRate: take.take.sampleRate });
      const owned: NonNullable<typeof previewRef.current> = { context };
      previewRef.current = owned;
      await context.resume();
      if (isOver()) return;
      const source = context.createBufferSource();
      owned.source = source;
      source.buffer = take.take.audioBuffer;
      source.connect(context.destination);
      source.onended = () => void stopPreview();
      source.start();
    } catch (reason) {
      if (isOver()) return;
      setError(reason instanceof Error ? reason.message : 'Playback could not start.');
      await stopPreview();
    }
  };

  const wav = async (take: ReviewedStem) => audioBufferToWav(take.take.audioBuffer, 24);
  const downloadBlob = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const withBusy = async (operation: (token: number) => Promise<void>) => {
    if (busyRef.current || runLockRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const token = ++operationTokenRef.current;
    try {
      await operation(token);
    } catch (reason) {
      if (token === operationTokenRef.current) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'The requested file operation failed. Reviewed recordings were kept.',
        );
      }
    } finally {
      if (token === operationTokenRef.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const download = (take: ReviewedStem) =>
    withBusy(async (token) => {
      const blob = await wav(take);
      if (token !== operationTokenRef.current) return;
      downloadBlob(blob, `${safeName(take.name, `track-${take.track}`)}.wav`);
    });

  const slice = (take: ReviewedStem) =>
    withBusy(async (token) => {
      const file = new File(
        [await wav(take)],
        `${safeName(take.name, `track-${take.track}`)}.wav`,
        { type: 'audio/wav' },
      );
      if (token === operationTokenRef.current) onSlice(file);
    });

  const downloadAll = () =>
    withBusy(async (token) => {
      const zip = new JSZip();
      const used = new Set<string>();
      const manifest = {
        format: 'OP-PatchStudio sequential OP-XY track recordings',
        timing: 'unverified; verify timing and isolation on physical hardware',
        midiState:
          'Original OP-XY mute state was not read or restored; cleanup requests all tracks 1–8 unmuted.',
        tracks: [] as Array<{
          track: number;
          name: string;
          file: string;
          sampleRate: number;
          channels: number;
          frames: number;
          settings: StemSettings;
          warnings: string[];
        }>,
      };
      for (const take of takesRef.current) {
        const base = safeName(take.name, `track-${take.track}`);
        let name = `${base}.wav`;
        let suffix = 2;
        while (used.has(name.toLowerCase())) name = `${base}-${suffix++}.wav`;
        used.add(name.toLowerCase());
        zip.file(name, await wav(take));
        manifest.tracks.push({
          track: take.track,
          name: take.name,
          file: name,
          sampleRate: take.take.sampleRate,
          channels: take.take.channels,
          frames: take.take.frames,
          settings: take.settings,
          warnings: take.warnings,
        });
      }
      const archiveName = 'op-xy-track-recordings.zip';
      zip.file('manifest.json', JSON.stringify(manifest, null, 2));
      const archive = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      if (archive.size > STEM_LIMITS.pcmBytes + 1024 * 1024)
        throw new Error('ZIP exceeds the recording export limit.');
      if (token === operationTokenRef.current) downloadBlob(archive, archiveName);
    });

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(0,0,0,.6)',
        display: 'grid',
        placeItems: 'center',
        padding: 12,
      }}
    >
      <DiscardConfirmation
        active={confirmDiscard}
        onKeep={() => setConfirmDiscard(false)}
        onDiscard={close}
      />
      <section
        ref={dialogRef}
        data-recording-modal="true"
        role="dialog"
        aria-modal="true"
        aria-hidden={confirmDiscard || undefined}
        aria-labelledby="stem-title"
        tabIndex={-1}
        style={{
          width: 'min(900px,100%)',
          maxHeight: '94vh',
          overflow: 'auto',
          background: 'var(--color-bg-primary, #fff)',
          color: 'var(--color-text-primary, #222)',
          borderRadius: 8,
        }}
      >
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 1,
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            padding: '1rem 1.25rem',
            borderBottom: '1px solid var(--color-border-medium, #888)',
            background: 'inherit',
          }}
        >
          <div>
            <p className="studio-eyebrow">Local-only recording</p>
            <h2 id="stem-title" style={{ margin: 0 }}>
              Record OP-XY tracks
            </h2>
          </div>
          <button
            type="button"
            data-initial-focus="true"
            onClick={requestClose}
            disabled={running}
            aria-describedby={running ? 'stem-close-hint' : undefined}
            style={button}
          >
            Close
          </button>
        </header>
        <main style={{ padding: '1rem 1.25rem', display: 'grid', gap: 16 }}>
          {(!support.secure || !support.audio || !support.worklet || !support.midi) && (
            <p role="alert">
              This feature needs Chrome or Edge on HTTPS with Web MIDI, audio input, and
              AudioWorklet. Existing WAV files can still be imported elsewhere in the studio.
            </p>
          )}
          <section style={box}>
            <h3>Record selected tracks one at a time</h3>
            <p>
              The OP-XY plays every track through one stereo output, so the app records one pass per
              ticked track. For each pass it asks the OP-XY to mute the other tracks’ notes, plays
              the pattern from the start, and records what comes out.
            </p>
            <SequenceDiagram tracks={tracks} />
            <p>
              {tracks.length
                ? `${tracks.length} pass${tracks.length === 1 ? '' : 'es'}, one after another, in track order. Each block above is one pass.`
                : 'Tick at least one track below to see its pass.'}
            </p>
          </section>
          <section style={box}>
            <h3>1. Connect</h3>
            <ol>
              <li>Connect the OP-XY stereo output to your computer audio input.</li>
              <li>
                On OP-XY, use COM settings to enable incoming MIDI clock/transport and the control
                messages required for CC9. Confirm the current options in the official guides below.
              </li>
              <li>
                Connect browser MIDI output to the OP-XY, then use Record test and listen for bleed,
                level, and timing.
              </li>
            </ol>
            <p>
              <a
                href="https://teenage.engineering/guides/op-xy/com"
                target="_blank"
                rel="noreferrer"
              >
                Official OP-XY COM guide (opens teenage.engineering)
              </a>
              {' · '}
              <a
                href="https://teenage.engineering/guides/op-xy/midi-references"
                target="_blank"
                rel="noreferrer"
              >
                Official OP-XY MIDI reference (opens teenage.engineering)
              </a>
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
              <button
                type="button"
                onClick={() => void enableAudio()}
                disabled={running || audioPending || !support.audio}
                style={button}
              >
                {audioPending ? 'Enabling audio...' : 'Enable audio'}
              </button>
              <button
                type="button"
                onClick={() => void refreshAudio()}
                disabled={running || audioPending}
                style={button}
              >
                Refresh inputs
              </button>
              <label>
                Audio input{' '}
                <select
                  aria-label="Audio input"
                  value={inputId}
                  disabled={running}
                  onChange={(event) => setInputId(event.target.value)}
                  style={button}
                >
                  <option value="">Choose input</option>
                  {inputs.map((input) => (
                    <option
                      key={input.deviceId || DEFAULT_INPUT}
                      value={input.deviceId || DEFAULT_INPUT}
                    >
                      {input.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => void enableMidi()}
                disabled={running || midiPending || !support.midi}
                style={button}
              >
                {midiPending ? 'Enabling MIDI...' : 'Enable MIDI'}
              </button>
              <label>
                MIDI output{' '}
                <select
                  aria-label="MIDI output"
                  value={outputId}
                  disabled={running}
                  onChange={(event) => setOutputId(event.target.value)}
                  style={button}
                >
                  <option value="">Choose output</option>
                  {outputs.map((output) => (
                    <option key={output.id} value={output.id}>
                      {output.name || output.id}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          <section style={box}>
            <h3>2. Choose tracks</h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit,minmax(max(130px,22%),1fr))',
                gap: 8,
              }}
            >
              {TRACKS.map((track) => (
                <label key={track} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={tracks.includes(track)}
                    disabled={running}
                    onChange={(event) =>
                      setTracks((current) =>
                        event.target.checked
                          ? [...current, track].sort((a, b) => a - b)
                          : current.filter((value) => value !== track),
                      )
                    }
                  />
                  Track {track}
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
              <NumberField
                label="BPM"
                value={bpm}
                min={40}
                max={240}
                set={setBpm}
                disabled={running}
              />
              <NumberField
                label="Bars (4/4)"
                value={bars}
                min={1}
                max={16}
                set={setBars}
                disabled={running}
              />
            </div>
            <p>
              Each recording is{' '}
              {(Number.isFinite(stemDuration(settings)) ? stemDuration(settings) : 0).toFixed(1)}{' '}
              seconds long: the pattern for the bars you chose, plus its tail, which is set under
              Advanced. Pattern plus tail can be 16 seconds at most.
            </p>
          </section>
          <section style={box}>
            <h3>3. Record</h3>
            <p>
              Mutes affect notes, not audio. Tails, live input, and effects can bleed into another
              track. This tool records existing tracks sequentially; it does not separate sources or
              promise perfect alignment.
            </p>
            <label style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={running}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              I understand recording will stop transport, control track mutes, and finish by
              requesting tracks 1–8 unmuted. The app cannot read or restore the original hardware
              mute state.
            </label>
            <p role="status" aria-live="polite">
              {status}
            </p>
            {error && <p role="alert">{error}</p>}
            {validation && (
              <p role="alert">
                {validation}{' '}
                {stopper && (
                  <button
                    type="button"
                    onClick={(event) =>
                      openAdvanced(event.currentTarget, `[aria-label="${stopper}"]`)
                    }
                    style={button}
                  >
                    Open it
                  </button>
                )}
              </p>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => void run(tracks[0])}
                disabled={running || busy || !tracks.length || !!validation}
                style={button}
              >
                Record test
              </button>
              <button
                type="button"
                onClick={() => void run()}
                disabled={running || busy || !tracks.length || !!validation}
                {...(running ? { style: button } : { className: 'studio-button-primary' })}
              >
                Record selected
              </button>
            </div>
            <p>
              Record test records only the first ticked track
              {tracks.length ? ` (track ${tracks[0]})` : ''} so you can check level, bleed, and
              timing. Record selected records every ticked track in turn.
            </p>
            <p>
              If a track fails, recording stops there and finished recordings stay in Review. To
              record the rest, leave only the missing tracks ticked and use Record selected again.
            </p>
            <p>
              Only Record test, Record selected, and Retry send MIDI. Enabling permissions,
              selecting devices, opening, and closing an untouched modal send nothing.
            </p>
          </section>
          <section style={box}>
            <h3>4. Review</h3>
            <p>
              Listen to each recording for bleed, level, and timing before you download it. The app
              has not verified timing or isolation. Retry records that track again and replaces its
              recording only if the new one completes.
            </p>
            {!takes.length ? (
              <p>No reviewed recordings yet.</p>
            ) : (
              takes.map((take) => (
                <div
                  key={take.track}
                  role="group"
                  aria-label={`Reviewed track ${take.track}`}
                  tabIndex={-1}
                  style={{
                    borderTop: '1px solid var(--color-border-medium, #888)',
                    padding: '.75rem 0',
                  }}
                >
                  <strong>Track {take.track}</strong> ·{' '}
                  {(take.take.frames / take.take.sampleRate).toFixed(2)} s · {take.take.sampleRate}{' '}
                  Hz · {take.take.channels === 1 ? 'mono' : 'stereo'} · timing and isolation
                  unverified
                  <label style={{ display: 'block' }}>
                    Name{' '}
                    <input
                      value={take.name}
                      disabled={running || busy}
                      onChange={(event) =>
                        setTakes((current) =>
                          current.map((item) =>
                            item.track === take.track
                              ? { ...item, name: event.target.value }
                              : item,
                          ),
                        )
                      }
                      style={button}
                    />
                  </label>
                  {take.warnings.map((warning) => (
                    <p key={warning} role="alert">
                      {warning}
                    </p>
                  ))}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => void play(take)}
                      disabled={running || busy}
                      style={button}
                    >
                      Play {take.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void run(take.track)}
                      disabled={running || busy}
                      style={button}
                    >
                      Retry track {take.track}
                    </button>
                    <button
                      type="button"
                      onClick={() => void download(take)}
                      disabled={running || busy}
                      style={button}
                    >
                      Download WAV
                    </button>
                    <button
                      type="button"
                      onClick={() => void slice(take)}
                      disabled={running || busy}
                      style={button}
                    >
                      Slice this recording
                    </button>
                    {/* The last one, so that a second click on it hits nothing else when it goes. */}
                    {playing === take.track && (
                      <button
                        type="button"
                        data-stop-playback
                        onClick={() => void stopPreview()}
                        style={button}
                      >
                        Stop playback
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
            {takes.length > 0 && (
              <button
                type="button"
                onClick={() => void downloadAll()}
                disabled={running || busy}
                style={button}
              >
                Download all ZIP
              </button>
            )}
          </section>
          <AdvancedSection changed={changed}>
            <div className="studio-guided-fields">
              {TRACKS.map((track) => (
                <label key={track}>
                  Track {track} name
                  <input
                    value={names[track] ?? `Track ${track}`}
                    disabled={running}
                    maxLength={80}
                    onChange={(event) =>
                      setNames((current) => ({ ...current, [track]: event.target.value }))
                    }
                    style={{ ...button, width: '100%', boxSizing: 'border-box' }}
                  />
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <NumberField
                label="Tail seconds"
                value={tail}
                min={0}
                max={4}
                step={0.1}
                set={setTail}
                disabled={running}
              />
              <NumberField
                label="Mute settling ms"
                value={settle}
                min={250}
                max={2000}
                set={setSettle}
                disabled={running}
              />
              <NumberField
                label="Input latency adjustment ms"
                value={latency}
                min={0}
                max={250}
                set={setLatency}
                disabled={running}
              />
            </div>
            <p>
              Timing remains unverified until you check a physical recording. A positive latency
              adjustment shifts the crop later, never earlier, without changing its length.
            </p>
            <p>
              The fixed 48 kHz stereo estimate is{' '}
              {(estimatedStemBytes(settings) / 1024 / 1024).toFixed(1)} MiB per track; actual-format
              limits are enforced before recording.
            </p>
          </AdvancedSection>
        </main>
        <footer
          style={{
            position: 'sticky',
            bottom: 0,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '1rem 1.25rem',
            borderTop: '1px solid var(--color-border-medium, #888)',
            background: 'var(--color-bg-secondary, #eee)',
          }}
        >
          <p
            id="stem-close-hint"
            style={{ margin: 0, marginRight: 'auto', alignSelf: 'center', flex: '1 1 260px' }}
          >
            {running
              ? 'Recording. Stop recording before closing.'
              : 'Stop recording ends a recording in progress and keeps finished recordings. Close leaves this window.'}
          </p>
          <button
            type="button"
            onClick={() => void stop()}
            disabled={!running}
            {...(running ? { className: 'studio-button-primary' } : { style: button })}
          >
            Stop recording
          </button>
        </footer>
      </section>
    </div>
  );
}

function DiscardConfirmation({
  active,
  onKeep,
  onDiscard,
}: {
  active: boolean;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  useOwnedDialog({ active, dialogRef, onClose: onKeep });
  if (!active) return null;
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2,
        display: 'grid',
        placeItems: 'center',
        padding: 16,
        background: 'rgba(0,0,0,.65)',
      }}
    >
      <section
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="discard-stems-title"
        tabIndex={-1}
        style={{
          ...box,
          width: 'min(440px,100%)',
          background: 'var(--color-bg-primary, #fff)',
          color: 'var(--color-text-primary, #222)',
          boxShadow: '0 1rem 3rem rgba(0,0,0,.4)',
        }}
      >
        <h3 id="discard-stems-title">Discard reviewed recordings?</h3>
        <p>
          Closing removes the recordings still in this review. Downloads are not removed from your
          computer.
        </p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" data-initial-focus="true" onClick={onKeep} style={button}>
            Keep reviewing
          </button>
          <button type="button" onClick={onDiscard} style={button}>
            Discard and close
          </button>
        </div>
      </section>
    </div>
  );
}

function SequenceDiagram({ tracks }: { tracks: number[] }) {
  const step = 280 / Math.max(tracks.length, 1);
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 300 100"
      style={{ display: 'block', width: '100%', maxWidth: 420, height: 'auto' }}
    >
      {Array.from({ length: STEM_LIMITS.tracks }, (_, index) => {
        const track = index + 1;
        const pass = tracks.indexOf(track);
        const y = 3 + index * 12;
        return (
          <g key={track}>
            <text x={0} y={y + 8} fontSize={8} fill="currentColor" opacity={pass < 0 ? 0.45 : 1}>
              {track}
            </text>
            <line
              x1={16}
              x2={296}
              y1={y + 5}
              y2={y + 5}
              stroke="currentColor"
              strokeWidth={1}
              opacity={0.25}
            />
            {pass >= 0 && (
              <rect
                x={16 + pass * step}
                y={y}
                width={Math.max(step - 3, 2)}
                height={10}
                rx={2}
                fill="currentColor"
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  set,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  set: (value: number) => void;
  disabled: boolean;
}) {
  return (
    <label>
      {label}
      <input
        aria-label={label}
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => set(Number(event.target.value))}
        style={{ ...button, width: 110, display: 'block' }}
      />
    </label>
  );
}
