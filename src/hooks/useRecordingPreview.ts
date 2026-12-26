import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppContext, type MultisampleFile } from '../context/AppContext';
import { loopsByItself } from '../utils/fileLoops';
import { framesToSeconds, normalizeSecondRanges } from '../utils/loopEditing';
import { useAudioPlayer } from './useAudioPlayer';

type Bounds = ReturnType<typeof normalizeSecondRanges>;
/** The recording as it is, or as a suggestion would make it. */
type Previewed = 'recording' | 'trim' | 'loop';
export type RecordingPreview = ReturnType<typeof useRecordingPreview>;

/** Plays one recording of an instrument at its own pitch. There is one preview, wherever it is started. */
export function useRecordingPreview(sample: MultisampleFile | undefined) {
  const { multisampleSettings: settings } = useAppContext().state;
  const { playWithADSR, releaseNote } = useAudioPlayer();
  const voice = useRef<{ id: string; what: Previewed; controller: AbortController } | null>(null);
  const [playing, setPlaying] = useState<Previewed | null>(null);
  const stop = useCallback(() => {
    const current = voice.current;
    voice.current = null;
    // It may still wait for the audio device.
    current?.controller.abort();
    if (current) releaseNote(current.id, true);
    setPlaying(null);
  }, [releaseNote]);
  /** Ends what plays a suggestion, when that is gone or no longer in view. */
  const stopSuggestion = useCallback(() => {
    if (voice.current && voice.current.what !== 'recording') stop();
  }, [stop]);
  useEffect(() => stop, [sample?.file, sample?.audioBuffer, stop]);

  const play = async (what: Previewed = 'recording', suggested?: Bounds) => {
    if (!sample?.audioBuffer) return;
    stop();
    const { audioBuffer } = sample,
      seconds = (frame: number) => framesToSeconds(frame, audioBuffer.sampleRate),
      { sample: range, loop } =
        suggested ??
        normalizeSecondRanges(
          audioBuffer.length,
          audioBuffer.sampleRate,
          { start: sample.inPoint, end: sample.outPoint },
          { start: sample.loopStart, end: sample.loopEnd },
        ),
      started = {
        id: `multisample-focus-${crypto.randomUUID()}`,
        what,
        controller: new AbortController(),
      };
    voice.current = started;
    setPlaying(what);
    const ended = () => {
      if (voice.current !== started) return;
      voice.current = null;
      setPlaying(null);
    };
    const result = await playWithADSR(audioBuffer, started.id, {
      playbackRate: 1,
      gain: settings.gain,
      pan: 0,
      adsr: settings.ampEnvelope,
      playMode: settings.playmode,
      velocity: 127,
      loopEnabled: what === 'loop' || loopsByItself(settings, sample),
      loopOnRelease: settings.loopOnRelease,
      loopStart: seconds(loop.start),
      loopEnd: seconds(loop.end),
      inFrame: range.start,
      outFrame: range.end,
      signal: started.controller.signal,
      onEnded: ended,
    });
    if (result === null) ended();
  };
  return { playing, play, stop, stopSuggestion };
}
