import { useCallback, useRef, useEffect } from 'react';
import { audioContextManager } from '../utils/audioContext';
import { AUDIO_CONSTANTS } from '../utils/constants';
import { normalizeFrameRange } from '../utils/loopEditing';
import {
  disconnectVoiceNodes,
  VoiceTimerRegistry,
  type FadeTimerTracker,
} from './audioVoiceLifecycle';

// Firefox fallback constants
const FIREFOX_FALLBACK_CONSTANTS = {
  MAX_FADE_DURATION: 30000, // 30 seconds protection timeout
  FADE_STEPS: 20, // Number of steps for manual fade
  CLEANUP_DELAY: 100, // Small delay after fade completes
} as const;

/**
 * How far ahead a release is scheduled, in seconds. The audio thread gets it at least one block of
 * 128 frames (3 ms) later. A curve that has begun by then is joined part-way, which is a jump.
 */
const RELEASE_LEAD = 0.01;
/** When a release is over, in milliseconds. The clock that it began by may be some blocks old. */
const releaseEndsAfter = (releaseTime: number) => (releaseTime + 2 * RELEASE_LEAD) * 1000;

// Timer tracking for memory leak prevention
// Type declaration for global active notes
declare global {
  interface Window {
    opPatchstudioActiveNotes?: string[];
  }
}

// Utility functions for safe global active notes management
const getGlobalActiveNotes = (): string[] => {
  if (typeof window === 'undefined') return [];
  if (!Array.isArray(window.opPatchstudioActiveNotes)) {
    window.opPatchstudioActiveNotes = [];
  }
  return window.opPatchstudioActiveNotes;
};

const addToGlobalActiveNotes = (noteId: string): void => {
  if (typeof window === 'undefined') return;
  const activeNotes = getGlobalActiveNotes();
  if (!activeNotes.includes(noteId)) {
    activeNotes.push(noteId);
  }
};

const removeFromGlobalActiveNotes = (noteId: string): void => {
  if (typeof window === 'undefined') return;
  const activeNotes = getGlobalActiveNotes();
  const idx = activeNotes.indexOf(noteId);
  if (idx !== -1) {
    activeNotes.splice(idx, 1);
  }
};

export interface AudioPlaybackOptions {
  startTime?: number;
  duration?: number;
  playbackRate?: number;
  gain?: number;
  pan?: number;
  reverse?: boolean;
  loopEnabled?: boolean;
  loopOnRelease?: boolean;
  loopStart?: number; // in seconds
  loopEnd?: number; // in seconds
}

export interface AudioPlayerState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
}

// ADSR envelope interface
export interface ADSRValues {
  attack: number; // 0-32767 (time)
  decay: number; // 0-32767 (time)
  sustain: number; // 0-32767 (level)
  release: number; // 0-32767 (time)
}

// TypeScript interface extension for GainNode with Firefox fallback properties
interface ExtendedGainNode extends GainNode {
  __cleanupCompleted?: boolean; // Flag to prevent double cleanup
}

// ADSR-enabled playback options
export interface ADSRPlaybackOptions extends AudioPlaybackOptions {
  adsr?: ADSRValues;
  playMode?: 'poly' | 'mono' | 'legato';
  velocity?: number; // 0-127
  inFrame?: number;
  outFrame?: number;
  onEnded?: () => void;
  signal?: AbortSignal;
}

/** A point of the attack or decay as it was scheduled. Two at one time are a step. */
interface EnvelopePoint {
  time: number;
  level: number;
}
const levelAt = (points: EnvelopePoint[], time: number): number => {
  const next = points.findIndex((point) => point.time > time);
  if (next === -1) return points.at(-1)?.level ?? 0;
  if (next === 0) return points[0].level;
  const from = points[next - 1],
    to = points[next];
  return from.level + ((to.level - from.level) * (time - from.time)) / (to.time - from.time);
};

// Note envelope state tracking
interface NoteEnvelopeState {
  owner: symbol;
  noteId: string;
  source: AudioBufferSourceNode;
  gainNode: GainNode;
  panNode: StereoPannerNode;
  envelopePhase: 'attack' | 'decay' | 'sustain' | 'release' | 'finished';
  startTime: number;
  releaseTime?: number;
  currentGain: number;
  envelope: EnvelopePoint[];
  adsr: ADSRValues;
  velocity: number;
  // Loop settings
  loopEnabled: boolean;
  loopOnRelease: boolean;
  loopStart?: number;
  loopEnd?: number;
  /** Tells the owner that the voice ended by itself. Taken away once used, or when it is stopped. */
  onEnded?: () => void;
}

// Browser detection for Web Audio API compatibility
const isFirefox = (): boolean => {
  if (typeof window === 'undefined') return false;
  return navigator.userAgent.includes('Firefox');
};

/** Exponential progress, fast at first, that is exactly 0 at the start and exactly 1 at the end. */
const curveProgress = (t: number, factor: number): number =>
  t >= 1 ? 1 : (1 - Math.exp(-factor * t)) / (1 - Math.exp(-factor));

// Shared Firefox fallback fade function
const createFirefoxFade = (
  gainNode: GainNode,
  startGain: number,
  fadeDuration: number,
  owner: symbol,
  timerRegistry: VoiceTimerRegistry,
  onComplete?: () => void,
): void => {
  const extendedGainNode = gainNode as ExtendedGainNode;
  const fadeSteps = FIREFOX_FALLBACK_CONSTANTS.FADE_STEPS;
  const stepDuration = (fadeDuration * 1000) / fadeSteps;
  const maxFadeDuration = FIREFOX_FALLBACK_CONSTANTS.MAX_FADE_DURATION;

  // What is left of the attack and decay would go on over the steps below. They are ramps between
  // points, so they can be cancelled at any time; Firefox cannot cancel a running value curve.
  const now = gainNode.context.currentTime;
  gainNode.gain.cancelScheduledValues(now);
  gainNode.gain.setValueAtTime(startGain, now);

  // Create timer tracker for this fade operation
  const timerTracker: FadeTimerTracker = {};

  // Add timeout protection to prevent runaway intervals
  timerTracker.fadeTimeoutProtection = window.setTimeout(() => {
    if (timerTracker.fadeInterval !== undefined) {
      clearInterval(timerTracker.fadeInterval);
      delete timerTracker.fadeInterval;
    }
    gainNode.gain.value = 0; // Emergency stop

    // Only cleanup if not already completed
    if (!extendedGainNode.__cleanupCompleted) {
      extendedGainNode.__cleanupCompleted = true;
      onComplete?.();
    }

    // Remove from registry
    timerRegistry.delete(owner);
  }, maxFadeDuration);

  let currentStep = 0;
  timerTracker.fadeInterval = window.setInterval(() => {
    currentStep++;
    const progress = currentStep / fadeSteps;

    // Higher factor = steeper fade. The last step is zero, so that the cut after it is silent.
    const fadeFactor = 3.0;
    gainNode.gain.value = Math.max(0, startGain) * (1 - curveProgress(progress, fadeFactor));

    if (currentStep >= fadeSteps) {
      if (timerTracker.fadeInterval !== undefined) {
        clearInterval(timerTracker.fadeInterval);
        delete timerTracker.fadeInterval;
      }
      if (timerTracker.fadeTimeoutProtection !== undefined) {
        clearTimeout(timerTracker.fadeTimeoutProtection);
        delete timerTracker.fadeTimeoutProtection;
      }

      // Schedule completion callback, but only if not already completed
      if (!extendedGainNode.__cleanupCompleted) {
        extendedGainNode.__cleanupCompleted = true;
        if (onComplete) {
          timerTracker.cleanupTimer = window.setTimeout(() => {
            onComplete();
            // Remove from registry after cleanup
            timerRegistry.delete(owner);
          }, FIREFOX_FALLBACK_CONSTANTS.CLEANUP_DELAY);
        } else {
          // Remove from registry immediately if no cleanup needed
          timerRegistry.delete(owner);
        }
      } else {
        // Remove from registry if already completed
        timerRegistry.delete(owner);
      }
    }
  }, stepDuration);

  // Register the timer tracker
  timerRegistry.set(owner, timerTracker);
};

export function useAudioPlayer() {
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const currentGainNodeRef = useRef<GainNode | null>(null);
  const playRequestRef = useRef(0);
  /** Which notes may still start: those that were asked for since all of them were last stopped. */
  const noteEpochRef = useRef(0);
  const currentPanNodeRef = useRef<StereoPannerNode | null>(null);
  const stateRef = useRef<AudioPlayerState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
  });

  // ADSR-specific state
  const activeNotesRef = useRef<Map<string, NoteEnvelopeState>>(new Map());
  const lastNoteRef = useRef<NoteEnvelopeState | null>(null);
  const voiceTimersRef = useRef(new VoiceTimerRegistry());

  // Track active timers for cleanup
  const activeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  // Browser detection for cross-browser compatibility
  const isFirefoxBrowser = isFirefox();

  // Standardized error handling utility
  const handleAudioError = useCallback(
    (error: unknown, context: string, fallbackAction?: () => void) => {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.warn(`Audio error in ${context}:`, errorMessage);

      if (fallbackAction) {
        try {
          fallbackAction();
        } catch (fallbackError) {
          console.warn(
            `Fallback action failed in ${context}:`,
            fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
          );
        }
      }
    },
    [],
  );

  // Cleanup verification utility to prevent memory leaks
  const verifyCleanup = useCallback((noteState: NoteEnvelopeState) => {
    const extendedGainNode = noteState.gainNode as ExtendedGainNode;

    // Verify all intervals and timeouts are cleared
    if (extendedGainNode.__cleanupCompleted) {
      return true;
    }

    // Check if there are any active timers for this note
    voiceTimersRef.current.clear(noteState.owner);

    return true;
  }, []);

  // Cleanup function for timer registry
  const cleanupTimerRegistry = useCallback((noteState?: NoteEnvelopeState) => {
    if (noteState) voiceTimersRef.current.clear(noteState.owner);
    else voiceTimersRef.current.clearAll();
  }, []);

  // Cleanup function to clear all active timers
  const clearAllTimers = useCallback(() => {
    activeTimersRef.current.forEach((timerId) => {
      clearTimeout(timerId);
    });
    activeTimersRef.current.clear();
  }, []);

  // Cleanup function to add a timer to tracking
  const addTimer = useCallback((timerId: ReturnType<typeof setTimeout>) => {
    activeTimersRef.current.add(timerId);
  }, []);

  // Cleanup function to remove a timer from tracking
  const removeTimer = useCallback((timerId: ReturnType<typeof setTimeout>) => {
    activeTimersRef.current.delete(timerId);
  }, []);

  // Centralized cleanup function for note state
  const cleanupNoteState = useCallback(
    (noteId: string, noteState: NoteEnvelopeState) => {
      try {
        // Stop the audio source if it's still playing
        if (noteState.source && noteState.source.buffer) {
          noteState.source.stop();
        }
      } catch (error) {
        // Only ignore "already stopped" errors, log others
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (
          !errorMessage.includes('already started') &&
          !errorMessage.includes('already stopped')
        ) {
          console.warn(`Unexpected error stopping audio source for note ${noteId}:`, errorMessage);
        }
      }

      // Clean up any fade intervals and timeout protection
      cleanupTimerRegistry(noteState);

      try {
        // Disconnect audio nodes
        disconnectVoiceNodes({
          source: noteState.source,
          gain: noteState.gainNode,
          panner: noteState.panNode,
        });
      } catch (error) {
        // Only ignore "already disconnected" errors, log others
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (!errorMessage.includes('already disconnected')) {
          console.warn(
            `Unexpected error disconnecting audio nodes for note ${noteId}:`,
            errorMessage,
          );
        }
      }

      // Remove from active notes tracking
      const ownsCurrentNote = activeNotesRef.current.get(noteId) === noteState;
      if (ownsCurrentNote) activeNotesRef.current.delete(noteId);

      // Remove from global active notes if it's a multisample
      if (ownsCurrentNote && noteId.startsWith('multisample-')) {
        removeFromGlobalActiveNotes(noteId);
      }

      // Update envelope phase
      noteState.envelopePhase = 'finished';
      // Whoever stops or replaces a voice knows that it is gone; a late timer must not say so.
      noteState.onEnded = undefined;

      // Clear last note reference if this was the last note
      if (lastNoteRef.current === noteState) {
        lastNoteRef.current = null;
      }

      // Verify cleanup completed successfully
      verifyCleanup(noteState);
    },
    [verifyCleanup, cleanupTimerRegistry],
  );

  // Clean up a voice whose release is over, and tell its owner, who did not stop it.
  const finishNote = useCallback(
    (noteId: string, noteState: NoteEnvelopeState) => {
      const { onEnded } = noteState;
      cleanupNoteState(noteId, noteState);
      onEnded?.();
    },
    [cleanupNoteState],
  );

  const stopCurrentPlayback = useCallback(() => {
    // One that is still waiting for the audio device does not start any more either.
    playRequestRef.current += 1;
    if (currentSourceRef.current) {
      try {
        currentSourceRef.current.stop();
      } catch (error) {
        // Only ignore "already stopped" errors, log others
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (
          !errorMessage.includes('already started') &&
          !errorMessage.includes('already stopped')
        ) {
          console.warn('Unexpected error stopping current playback:', errorMessage);
        }
      }
      try {
        currentSourceRef.current.disconnect();
      } catch {
        /* already disconnected */
      }
      currentSourceRef.current = null;
    }
    if (currentGainNodeRef.current) {
      try {
        currentGainNodeRef.current.disconnect();
      } catch (error) {
        // Only ignore "already disconnected" errors, log others
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (!errorMessage.includes('already disconnected')) {
          console.warn('Unexpected error disconnecting current gain node:', errorMessage);
        }
      }
      currentGainNodeRef.current = null;
    }
    if (currentPanNodeRef.current) {
      try {
        currentPanNodeRef.current.disconnect();
      } catch (error) {
        // Only ignore "already disconnected" errors, log others
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (!errorMessage.includes('already disconnected')) {
          console.warn('Unexpected error disconnecting current pan node:', errorMessage);
        }
      }
      currentPanNodeRef.current = null;
    }
    stateRef.current.isPlaying = false;
  }, []);

  // Convert 0-32767 ADSR values to seconds and levels
  const convertADSRValues = useCallback((adsr: ADSRValues) => {
    // Convert 0-32767 to 0-100%
    const attackPercent = adsr.attack / 32767;
    const decayPercent = adsr.decay / 32767;
    const sustainPercent = adsr.sustain / 32767;
    const releasePercent = adsr.release / 32767;

    // Browser-only approximate quadratic mapping (0-30 seconds); raw values remain export truth.
    const attackTime = Math.pow(attackPercent, 2) * 30;

    const decayTime = Math.pow(decayPercent, 2) * 30;

    // Sustain: 0-1 (linear, this is a level)
    const sustainLevel = sustainPercent;

    const releaseTime = Math.pow(releasePercent, 2) * 30;

    return { attackTime, decayTime, sustainLevel, releaseTime };
  }, []);

  // Cleanup on component unmount
  useEffect(() => {
    const activeNotes = activeNotesRef.current;
    return () => {
      // Clear all active timers when component unmounts
      clearAllTimers();

      // Clean up timer registry to prevent memory leaks
      cleanupTimerRegistry();

      // Stop all active notes
      for (const [noteId, noteState] of activeNotes) {
        cleanupNoteState(noteId, noteState);
      }
      activeNotes.clear();
      noteEpochRef.current += 1;

      // Stop current playback
      stopCurrentPlayback();
    };
  }, [clearAllTimers, stopCurrentPlayback, cleanupNoteState, cleanupTimerRegistry]);

  // Generate exponential curve points for Web Audio API
  const generateExponentialCurve = useCallback(
    (startValue: number, endValue: number, factor: number, numPoints: number = 50): number[] => {
      const points: number[] = [];

      for (let i = 0; i <= numPoints; i++) {
        const t = i / numPoints;
        // Exponential curve: fast start, slow finish (convex)
        points.push(startValue + (endValue - startValue) * curveProgress(t, factor));
      }
      // Exactly on the target, so that nothing jumps where the curve ends.
      points[numPoints] = endValue;

      return points;
    },
    [],
  );

  // Preserve the curve's linear interpolation without reserving an interval.
  // Native value curves clamp past start times to currentTime; if the audio
  // clock advances between calls, adjacent attack/decay curves can overlap
  // and throw before the source starts. Point ramps tolerate that clock advance.
  const scheduleEnvelopeSegment = useCallback(
    (param: AudioParam, values: number[], startTime: number, duration: number): EnvelopePoint[] => {
      const points = Float32Array.from(values);
      param.setValueAtTime(points[0], startTime);
      const scheduled = [{ time: startTime, level: points[0] }];
      for (let index = 1; index < points.length; index += 1) {
        const time = startTime + duration * (index / (points.length - 1));
        param.linearRampToValueAtTime(points[index], time);
        scheduled.push({ time, level: points[index] });
      }
      return scheduled;
    },
    [],
  );

  // Apply ADSR envelope to a gain node using exponential curves, and return what was scheduled
  const applyADSREnvelope = useCallback(
    (
      gainNode: GainNode,
      adsr: ADSRValues,
      startTime: number,
      velocityScale: number = 1,
    ): EnvelopePoint[] => {
      const envelope: EnvelopePoint[] = [];
      const { attackTime, decayTime, sustainLevel } = convertADSRValues(adsr);

      // Scale the envelope by velocity
      const scaledSustainLevel = sustainLevel * velocityScale;
      const scaledAttackPeak = 1 * velocityScale;

      // Cancel any existing scheduled operations to prevent overlaps
      gainNode.gain.cancelScheduledValues(startTime);

      // Set initial gain to 0
      gainNode.gain.setValueAtTime(0, startTime);

      if (attackTime > 0) {
        // Attack: exponential curve (factor 1.5 like the visual envelope)
        const attackCurve = generateExponentialCurve(0, scaledAttackPeak, 1.5);
        envelope.push(
          ...scheduleEnvelopeSegment(gainNode.gain, attackCurve, startTime, attackTime),
        );
      } else {
        // Instant attack
        gainNode.gain.setValueAtTime(scaledAttackPeak, startTime);
        envelope.push({ time: startTime, level: scaledAttackPeak });
      }

      const attackEndTime = startTime + attackTime;

      if (decayTime > 0) {
        // Decay: exponential curve to sustain level
        const decayCurve = generateExponentialCurve(scaledAttackPeak, scaledSustainLevel, 2.0);
        envelope.push(
          ...scheduleEnvelopeSegment(gainNode.gain, decayCurve, attackEndTime, decayTime),
        );
      } else {
        // Instant decay to sustain
        gainNode.gain.setValueAtTime(scaledSustainLevel, attackEndTime);
      }

      // Sustain level is maintained until note release
      const decayEndTime = attackEndTime + decayTime;
      gainNode.gain.setValueAtTime(scaledSustainLevel, decayEndTime);
      envelope.push({ time: decayEndTime, level: scaledSustainLevel });

      return envelope;
    },
    [convertADSRValues, generateExponentialCurve, scheduleEnvelopeSegment],
  );

  /** Fades to zero. Until the fade begins, the gain stays on the way that it was scheduled. */
  const scheduleReleaseCurve = useCallback(
    (gainNode: GainNode, envelope: EnvelopePoint[], releaseTime: number) => {
      const { gain, context } = gainNode;
      const now = context.currentTime;
      const start = now + RELEASE_LEAD;
      const heard = gain.value;
      let level = levelAt(envelope, start);
      if (Math.abs(levelAt(envelope, now) - heard) < 0.01) {
        gain.cancelScheduledValues(start);
      } else {
        // The gain is not where the envelope says. Then what is heard counts, and is held.
        level = heard;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(level, now);
      }
      // The same line again, up to the start: cancelling took away the ramp that led past it.
      gain.linearRampToValueAtTime(level, start);
      gain.setValueCurveAtTime(generateExponentialCurve(level, 0, 2.0), start, releaseTime);
    },
    [generateExponentialCurve],
  );

  // Release a note with ADSR envelope
  const releaseNoteWithADSR = useCallback(
    (
      gainNode: GainNode,
      adsr: ADSRValues,
      releaseTime: number,
      noteId?: string,
      noteState?: NoteEnvelopeState,
    ) => {
      const { releaseTime: adsrReleaseTime } = convertADSRValues(adsr);

      // Ensure we're not scheduling operations in the past
      const currentTime = gainNode.context.currentTime;
      const safeReleaseTime = Math.max(
        releaseTime,
        currentTime + AUDIO_CONSTANTS.AUDIO_SCHEDULE_BUFFER,
      );

      // Before cancelling, which puts a ramp back to where it began.
      const currentGain = gainNode.gain.value;
      try {
        if (adsrReleaseTime > 0) {
          // Release: exponential curve to 0
          scheduleReleaseCurve(gainNode, noteState?.envelope ?? [], adsrReleaseTime);
        } else {
          // Instant release, without what is still scheduled
          gainNode.gain.cancelScheduledValues(safeReleaseTime);
          gainNode.gain.setValueAtTime(0, safeReleaseTime);
        }
      } catch (error) {
        // Standardized error handling with fallback
        handleAudioError(error, 'releaseNoteWithADSR setValueCurveAtTime');

        // Fallback for Firefox browser
        if (isFirefoxBrowser) {
          if (adsrReleaseTime > 0) {
            // Use shared Firefox fallback function
            if (noteId && noteState) {
              createFirefoxFade(
                gainNode,
                currentGain,
                adsrReleaseTime,
                noteState.owner,
                voiceTimersRef.current,
                () => finishNote(noteId, noteState),
              );
            } else {
              createFirefoxFade(
                gainNode,
                currentGain,
                adsrReleaseTime,
                Symbol('unowned-fade'),
                voiceTimersRef.current,
                () => {
                  // No cleanup callback for unknown notes
                },
              );
            }
          } else {
            // Instant release for fallback
            gainNode.gain.value = 0;
          }
        } else {
          // For other browsers, fall back to direct value assignment
          gainNode.gain.cancelScheduledValues(currentTime);
          gainNode.gain.value = 0;
        }
      }
    },
    [finishNote, convertADSRValues, scheduleReleaseCurve, handleAudioError, isFirefoxBrowser],
  );

  // Trigger release phase for a note
  const triggerRelease = useCallback(
    (noteId: string) => {
      const noteState = activeNotesRef.current.get(noteId);
      if (!noteState) {
        return;
      }

      // Prevent multiple release calls on the same note
      if (noteState.envelopePhase === 'release' || noteState.envelopePhase === 'finished') {
        return;
      }

      const audioContext = noteState.gainNode.context;
      const currentTime = audioContext.currentTime;
      const { releaseTime: adsrReleaseTime } = convertADSRValues(noteState.adsr);

      // Handle loop on release behavior
      if (noteState.loopEnabled && noteState.loopOnRelease) {
        // “Loop forever” continues the already-looping section through release.
        noteState.source.loop = true;
        noteState.source.loopStart = noteState.loopStart ?? 0;
        noteState.source.loopEnd = noteState.loopEnd ?? noteState.source.buffer?.duration ?? 1;

        // For loop on release, apply a gentle release envelope but don't stop the note
        noteState.envelopePhase = 'release';
        noteState.releaseTime = currentTime;

        if (adsrReleaseTime > 0) {
          // Use Firefox-compatible release logic for loop on release
          if (isFirefoxBrowser) {
            // Use shared Firefox fallback function with cleanup callback
            createFirefoxFade(
              noteState.gainNode,
              noteState.gainNode.gain.value,
              adsrReleaseTime,
              noteState.owner,
              voiceTimersRef.current,
              () => finishNote(noteId, noteState),
            );
          } else {
            // Chrome/other browsers: use the original Web Audio API approach
            try {
              scheduleReleaseCurve(noteState.gainNode, noteState.envelope, adsrReleaseTime);

              // Schedule cleanup after the release phase completes
              const timerId = setTimeout(() => {
                finishNote(noteId, noteState);
                removeTimer(timerId);
              }, releaseEndsAfter(adsrReleaseTime));

              addTimer(timerId);
            } catch (error) {
              handleAudioError(error, 'loop on release Web Audio API', () => {
                finishNote(noteId, noteState);
              });
            }
          }
        } else {
          finishNote(noteId, noteState);
        }
        return;
      }

      // Standard release behavior (no loop on release)
      try {
        releaseNoteWithADSR(noteState.gainNode, noteState.adsr, currentTime, noteId, noteState);
        noteState.envelopePhase = 'release';
        noteState.releaseTime = currentTime;
      } catch (error) {
        console.warn('Error during ADSR release, falling back to instant stop:', error);
        // Fallback: use centralized cleanup
        finishNote(noteId, noteState);
        return;
      }

      // For regular looping (loopEnabled), disable the loop when releasing so it can end naturally
      if (noteState.loopEnabled && !noteState.loopOnRelease) {
        noteState.source.loop = false;
      }

      // For instant release (0ms), stop the source and clean up immediately
      if (adsrReleaseTime <= 0) {
        try {
          noteState.source.stop();
        } catch (error) {
          // Only ignore "already stopped" errors, log others
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (
            !errorMessage.includes('already started') &&
            !errorMessage.includes('already stopped')
          ) {
            console.warn(
              `Unexpected error stopping source for instant release (note ${noteId}):`,
              errorMessage,
            );
          }
        }
        // Small delay to ensure the gain change has been applied
        const timerId = setTimeout(() => {
          finishNote(noteId, noteState);
          removeTimer(timerId);
        }, 10);
        addTimer(timerId);
      } else {
        // Clean up after release phase
        const timerId = setTimeout(() => {
          // For regular looping notes, stop the source explicitly since it won't end naturally
          // But for loop on release notes, don't stop the source - let it continue looping
          if (noteState.loopEnabled && !noteState.loopOnRelease) {
            try {
              noteState.source.stop();
            } catch (error) {
              // Only ignore "already stopped" errors, log others
              const errorMessage = error instanceof Error ? error.message : String(error);
              if (
                !errorMessage.includes('already started') &&
                !errorMessage.includes('already stopped')
              ) {
                console.warn(
                  `Unexpected error stopping source for release phase (note ${noteId}):`,
                  errorMessage,
                );
              }
            }
          }
          finishNote(noteId, noteState);
          removeTimer(timerId);
        }, releaseEndsAfter(adsrReleaseTime));
        addTimer(timerId);
      }
    },
    [
      addTimer,
      finishNote,
      convertADSRValues,
      handleAudioError,
      isFirefoxBrowser,
      releaseNoteWithADSR,
      removeTimer,
      scheduleReleaseCurve,
    ],
  );

  // Play with ADSR envelope support
  const playWithADSR = useCallback(
    async (audioBuffer: AudioBuffer, noteId: string, options: ADSRPlaybackOptions = {}) => {
      const epoch = noteEpochRef.current,
        cancelled = () => options.signal?.aborted || epoch !== noteEpochRef.current;
      try {
        if (cancelled()) return null;
        const audioContext = await audioContextManager.getAudioContext();
        if (cancelled()) return null;

        // Ensure audio context is fully ready before proceeding
        if (audioContext.state !== 'running' && typeof audioContext.resume === 'function') {
          console.warn('Audio context not running, attempting to resume...');
          await audioContext.resume();
          if (cancelled()) return null;

          // Wait for the audio context to be fully running with proper error handling
          let attempts = 0;
          const maxAttempts = 50; // 5 seconds maximum wait time
          const checkInterval = 100; // Check every 100ms

          while (attempts < maxAttempts) {
            const currentState = audioContext.state as string;
            if (currentState === 'running') {
              break;
            }

            // Track the timeout for proper cleanup
            const resumeTimer = setTimeout(() => {
              // This is just a delay, no action needed
            }, checkInterval);
            addTimer(resumeTimer);

            await new Promise((resolve) => {
              const resolveTimer = setTimeout(resolve, checkInterval);
              addTimer(resolveTimer);
            });
            if (cancelled()) return null;
            removeTimer(resumeTimer);
            attempts++;
          }

          const finalState = audioContext.state as string;
          if (finalState !== 'running') {
            throw new Error(
              `Audio context failed to resume after ${maxAttempts * checkInterval}ms. State: ${finalState}`,
            );
          }

          // Additional small delay to ensure context is fully stable
          const stabilityTimer = setTimeout(() => {
            // This is just a delay, no action needed
          }, 50);
          addTimer(stabilityTimer);

          await new Promise((resolve) => {
            const resolveTimer = setTimeout(resolve, 50);
            addTimer(resolveTimer);
          });
          if (cancelled()) return null;
          removeTimer(stabilityTimer);
        }

        const playMode = options.playMode ?? 'poly';
        const velocity = options.velocity ?? 127;
        const adsr = options.adsr ?? { attack: 0, decay: 0, sustain: 32767, release: 0 };

        // Handle play mode logic
        if (playMode === 'mono') {
          // Stop all current notes immediately
          for (const [id, noteState] of activeNotesRef.current) {
            cleanupNoteState(id, noteState);
          }
          lastNoteRef.current = null;
        } else if (playMode === 'legato' && lastNoteRef.current) {
          // In legato mode, if there's an active note, don't retrigger envelope
          // Just update the pitch/playback rate
          const lastNote = lastNoteRef.current;
          // One that is being released fades out, and the new key would fade with it.
          if (lastNote.envelopePhase !== 'finished' && lastNote.envelopePhase !== 'release') {
            // Update the existing note's playback rate instead of creating new one
            lastNote.source.playbackRate.value = options.playbackRate || 1;
            return noteId;
          }
        }

        // Create new audio nodes for this note
        if (cancelled()) return null;
        const source = audioContext.createBufferSource();
        const gainNode = audioContext.createGain();
        const panNode = audioContext.createStereoPanner();

        const hasSelectedRange = options.inFrame !== undefined || options.outFrame !== undefined;
        const selectedRange = hasSelectedRange
          ? normalizeFrameRange(audioBuffer.length, {
              start: options.inFrame,
              end: options.outFrame,
            })
          : { start: 0, end: audioBuffer.length };
        const selectedLength = selectedRange.end - selectedRange.start;
        let playbackBuffer = audioBuffer;
        // The whole sound needs no copy, which would cost time at every key.
        if (selectedLength !== audioBuffer.length || options.reverse) {
          playbackBuffer = audioContext.createBuffer(
            audioBuffer.numberOfChannels,
            selectedLength,
            audioBuffer.sampleRate,
          );
          for (let channel = 0; channel < audioBuffer.numberOfChannels; channel += 1) {
            const input = audioBuffer.getChannelData(channel);
            const output = playbackBuffer.getChannelData(channel);
            for (let index = 0; index < selectedLength; index += 1) {
              const sourceIndex = options.reverse
                ? selectedRange.end - 1 - index
                : selectedRange.start + index;
              output[index] = input[sourceIndex];
            }
          }
        }

        // Configure source
        source.buffer = playbackBuffer;
        source.playbackRate.value = options.playbackRate ?? 1;

        // Configure looping if enabled
        const loopEnabled = options.loopEnabled ?? false;
        const loopOnRelease = options.loopOnRelease ?? false;
        const selectionStartSeconds = selectedRange.start / audioBuffer.sampleRate;
        const requestedLoopStart =
          (options.loopStart ?? selectionStartSeconds) - selectionStartSeconds;
        const requestedLoopEnd =
          (options.loopEnd ?? selectedRange.end / audioBuffer.sampleRate) - selectionStartSeconds;
        const loopStart = options.reverse
          ? playbackBuffer.duration - requestedLoopEnd
          : requestedLoopStart;
        const loopEnd = options.reverse
          ? playbackBuffer.duration - requestedLoopStart
          : requestedLoopEnd;
        source.loop = loopEnabled;

        if (loopEnabled) {
          // Validate loop points
          const oneFrame = 1 / playbackBuffer.sampleRate;
          const validLoopStart = Math.max(
            0,
            Math.min(loopStart, playbackBuffer.duration - oneFrame),
          );
          const validLoopEnd = Math.max(
            validLoopStart + oneFrame,
            Math.min(loopEnd, playbackBuffer.duration),
          );

          source.loop = true;
          source.loopStart = validLoopStart;
          source.loopEnd = validLoopEnd;
        }

        // Configure pan
        const panValue =
          options.pan !== undefined ? Math.max(-1, Math.min(1, options.pan / 100)) : 0;
        panNode.pan.value = panValue;

        // Connect nodes
        source.connect(gainNode);
        gainNode.connect(panNode);
        panNode.connect(audioContext.destination);

        // Apply ADSR envelope
        const startTime = audioContext.currentTime;
        const velocityScale = (velocity / 127) * Math.pow(10, (options.gain ?? 0) / 20);
        const envelope = applyADSREnvelope(gainNode, adsr, startTime, velocityScale);

        // Calculate timing
        const bufferStartTime = Math.max(
          0,
          Math.min(options.startTime ?? 0, playbackBuffer.duration),
        );
        const duration = options.duration ?? playbackBuffer.duration - bufferStartTime;

        // Start playback
        if (loopEnabled) {
          // For looping, don't pass duration to allow infinite loop
          source.start(0, bufferStartTime);
        } else if (duration > 0) {
          // For non-looping, use duration if specified
          source.start(0, bufferStartTime, duration);
        } else {
          source.start(0, bufferStartTime);
        }

        // Create note state
        const noteState: NoteEnvelopeState = {
          owner: Symbol(noteId),
          noteId,
          source,
          gainNode,
          panNode,
          envelopePhase: 'attack',
          startTime,
          currentGain: velocityScale,
          envelope,
          adsr,
          velocity,
          loopEnabled,
          loopOnRelease,
          loopStart,
          loopEnd,
          onEnded: options.onEnded,
        };

        // Store note state. A voice that is replaced under its name could not be released any more,
        // so it stops, and it has nothing more to tell.
        const replaced = activeNotesRef.current.get(noteId);
        if (replaced) cleanupNoteState(noteId, replaced);
        activeNotesRef.current.set(noteId, noteState);
        lastNoteRef.current = noteState;

        // Track all active multisample noteIds globally for robust release
        if (noteId.startsWith('multisample-')) {
          addToGlobalActiveNotes(noteId);
        }

        // Set up cleanup when source ends
        source.onended = () => {
          const { onEnded } = noteState;
          noteState.onEnded = undefined;
          const currentNoteState = activeNotesRef.current.get(noteId);
          // Only clean up if the note is not in release phase (ADSR will handle cleanup)
          if (currentNoteState === noteState && noteState.envelopePhase !== 'release') {
            cleanupNoteState(noteId, noteState);
          } else if (currentNoteState !== noteState) {
            disconnectVoiceNodes({ source, gain: gainNode, panner: panNode });
          }
          onEnded?.();
        };

        return noteId;
      } catch (error) {
        console.error('Error playing audio with ADSR:', error);
        return null;
      }
    },
    [addTimer, applyADSREnvelope, cleanupNoteState, removeTimer],
  );

  // Release a specific note or notes matching a pattern
  const releaseNote = useCallback(
    (noteId: string, forceStop: boolean = false) => {
      const handleNote = (id: string) => {
        if (forceStop) {
          // Force stop the note even if it's in loop on release mode
          const noteState = activeNotesRef.current.get(id);
          if (noteState) {
            cleanupNoteState(id, noteState);
          }
        } else {
          triggerRelease(id);
        }
      };

      // Check if this is a pattern (contains wildcard or is a base pattern)
      if (noteId.includes('*') || noteId.endsWith('-')) {
        // Pattern matching: find all notes that start with the pattern. A dash at its end counts:
        // without it, note 6 would also be the start of notes 60 to 69.
        const pattern = noteId.replace('*', '');
        for (const [id] of activeNotesRef.current) {
          if (id.startsWith(pattern)) {
            handleNote(id);
          }
        }
      } else {
        // Exact match
        handleNote(noteId);
      }
    },
    [cleanupNoteState, triggerRelease],
  );

  // Release all notes
  const releaseAllNotes = useCallback(() => {
    for (const [noteId] of activeNotesRef.current) {
      triggerRelease(noteId);
    }
  }, [triggerRelease]);

  // Force stop all notes (useful for cleaning up looped notes)
  const stopAllNotes = useCallback(() => {
    // One that is still waiting for the audio device does not start any more either.
    noteEpochRef.current += 1;
    for (const [noteId] of activeNotesRef.current) {
      releaseNote(noteId, true); // Force stop
    }
  }, [releaseNote]);

  // Get active notes count
  const getActiveNotesCount = useCallback(() => {
    return activeNotesRef.current.size;
  }, []);

  /** True when the sound has started, false when it could not, and null when it was stopped first. */
  const play = useCallback(
    async (
      audioBuffer: AudioBuffer,
      options: AudioPlaybackOptions & {
        inFrame?: number;
        outFrame?: number;
      } = {},
    ): Promise<boolean | null> => {
      // Stop any current playback
      stopCurrentPlayback();
      const request = playRequestRef.current;

      try {
        const audioContext = await audioContextManager.getAudioContext();
        if (request !== playRequestRef.current) return null;
        let buffer = audioBuffer;

        // Apply reverse if enabled
        if (options.reverse) {
          const revBuffer = audioContext.createBuffer(
            buffer.numberOfChannels,
            buffer.length,
            buffer.sampleRate,
          );
          for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
            const srcData = buffer.getChannelData(ch);
            const dstData = revBuffer.getChannelData(ch);
            for (let i = 0, j = srcData.length - 1; i < srcData.length; i++, j--) {
              dstData[i] = srcData[j];
            }
          }
          buffer = revBuffer;
        }

        // Create audio nodes
        const source = audioContext.createBufferSource();
        const gainNode = audioContext.createGain();
        const panNode = audioContext.createStereoPanner();

        // Store references
        currentSourceRef.current = source;
        currentGainNodeRef.current = gainNode;
        currentPanNodeRef.current = panNode;

        // Configure source
        source.buffer = buffer;
        source.playbackRate.value = options.playbackRate || 1;

        // Configure gain
        const gainValue = options.gain !== undefined ? Math.pow(10, options.gain / 20) : 1;
        gainNode.gain.value = gainValue;

        // Configure pan
        const panValue =
          options.pan !== undefined ? Math.max(-1, Math.min(1, options.pan / 100)) : 0;
        panNode.pan.value = panValue;

        // Connect nodes
        source.connect(gainNode);
        gainNode.connect(panNode);
        panNode.connect(audioContext.destination);

        // Set up event handlers
        source.onended = () => {
          disconnectVoiceNodes({ source, gain: gainNode, panner: panNode });
          if (currentSourceRef.current !== source) return;
          stateRef.current.isPlaying = false;
          currentSourceRef.current = null;
          currentGainNodeRef.current = null;
          currentPanNodeRef.current = null;
        };

        // Calculate timing - support both frame-based and time-based selection
        let startTime = options.startTime || 0;
        let duration = options.duration || buffer.duration - startTime;

        // If frame-based selection is provided, calculate timing from frames
        if (options.inFrame !== undefined && options.outFrame !== undefined) {
          // Backwards, the selection begins at its last frame, counted from the end of the sound.
          const firstFrame = options.reverse
            ? Math.max(0, audioBuffer.length - options.outFrame)
            : options.inFrame;
          startTime = (firstFrame / audioBuffer.length) * audioBuffer.duration;
          duration =
            ((options.outFrame - options.inFrame) / audioBuffer.length) * audioBuffer.duration;
        }

        // Update state
        stateRef.current.isPlaying = true;
        stateRef.current.currentTime = startTime;
        stateRef.current.duration = duration;

        // Start playback
        if (duration > 0) {
          source.start(0, startTime, duration);
        } else {
          source.start(0, startTime);
        }

        return true;
      } catch (error) {
        if (request !== playRequestRef.current) return null;
        console.error('Error playing audio:', error);
        stateRef.current.isPlaying = false;
        return false;
      }
    },
    [stopCurrentPlayback],
  );

  const stop = useCallback(() => {
    stopCurrentPlayback();
  }, [stopCurrentPlayback]);

  const getState = useCallback((): AudioPlayerState => {
    return { ...stateRef.current };
  }, []);

  return {
    play,
    stop,
    stopCurrentPlayback,
    getState,
    // ADSR-specific methods
    playWithADSR,
    releaseNote,
    releaseAllNotes,
    stopAllNotes,
    getActiveNotesCount,
  };
}
