import { physicalKeyRows, bankKeys, drumComputerKeyHint } from './drumKeyboardBindings';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAppContext } from '../../context/AppContext';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { useWebMidi } from '../../hooks/useWebMidi';
import type { MidiEvent } from '../../utils/midi';
import type { WebMidiState, WebMidiHookReturn } from '../../hooks/useWebMidi';
import { shouldIgnoreKeyboardKeyDown } from '../../utils/keyboardOwnership';
import { AUDIO_FILE_ACCEPT } from '../../utils/audioFormats';
import './DrumKeyboardDesign.css';

// Drum key mapping for two octaves (matching legacy)
const drumKeyMap = [
  // Lower octave (octave 0)
  {
    // top row (offset like a real keyboard)
    W: { label: 'KD2', idx: 1 }, // index 1 = sample 2
    E: { label: 'SD2', idx: 3 }, // index 3 = sample 4
    R: { label: 'CLP', idx: 5 }, // index 5 = sample 6
    Y: { label: 'CH', idx: 8 }, // index 8 = sample 9
    U: { label: 'OH', idx: 10 }, // index 10 = sample 11
    // bottom row
    A: { label: 'KD1', idx: 0 }, // index 0 = sample 1
    S: { label: 'SD1', idx: 2 }, // index 2 = sample 3
    D: { label: 'RIM', idx: 4 }, // index 4 = sample 5
    F: { label: 'TB', idx: 6 }, // index 6 = sample 7
    G: { label: 'SH', idx: 7 }, // index 7 = sample 8
    H: { label: 'CL', idx: 9 }, // index 9 = sample 10
    J: { label: 'CAB', idx: 11 }, // index 11 = sample 12
  },
  // Upper octave (octave 1)
  {
    // top row (offset like a real keyboard)
    W: { label: 'RC', idx: 13 }, // index 13 = ride cymbal
    E: { label: 'CC', idx: 15 }, // index 15 = crash cymbal
    R: { label: 'COW', idx: 17 }, // index 17 = cowbell
    Y: { label: 'LC', idx: 20 }, // index 20 = low conga
    U: { label: 'HC', idx: 22 }, // index 22 = hi-conga
    // bottom row
    A: { label: 'LT1', idx: 12 }, // index 12 = low tom
    S: { label: 'MT', idx: 14 }, // index 14 = mid-tom
    D: { label: 'HT', idx: 16 }, // index 16 = hi-tom
    F: { label: 'TRI', idx: 18 }, // index 18 = triangle
    G: { label: 'LT2', idx: 19 }, // index 19 = low tom alt
    H: { label: 'WS', idx: 21 }, // index 21 = wood stick
    J: { label: 'GUI', idx: 23 }, // index 23 = guiro
  },
];

const drumIndexByMidiNote: Record<number, number> = Object.fromEntries(
  Array.from({ length: 24 }, (_, index) => [53 + index, index]),
);
const keyByDrumIndex = [
  'A',
  'W',
  'S',
  'E',
  'D',
  'R',
  'F',
  'G',
  'Y',
  'H',
  'U',
  'J',
  'A',
  'W',
  'S',
  'E',
  'D',
  'R',
  'F',
  'G',
  'Y',
  'H',
  'U',
  'J',
];

const audioExtension = /\.(wav|aiff?|mp3|m4a|ogg|flac)$/i;

// Organize mode label mapping
// White key indices (lower row) in order
const lowerIndices = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23];
// Black key indices (upper row) in order
const upperIndices = [1, 3, 5, 8, 10, 13, 15, 17, 20, 22];

// Exact cap exports and geometry from approved Figma frame 453:4448.
const designCapPairs = [
  ['97543.svg', '62ed7.svg'],
  ['e4def.svg', 'd9ee0.svg'],
  ['36434.svg', 'e9fff.svg'],
  ['1dabd.svg', 'ba4db.svg'],
  ['8185b.svg', '967d1.svg'],
  ['e8e49.svg', 'b3e99.svg'],
  ['3db8e.svg', 'cc917.svg'],
  ['400ab.svg', '4bdcd.svg'],
  ['2c7b4.svg', '7b99a.svg'],
  ['06ff3.svg', '3eed6.svg'],
  ['098a8.svg', '2e6e1.svg'],
  ['4c8f6.svg', 'c5739.svg'],
  ['05d9a.svg', '341f7.svg'],
  ['41943.svg', '9e72a.svg'],
] as const;
const designUpperPositions = [74, 166, 258, 442, 534, 718, 810, 902, 1086, 1178];
const capAsset = (file: string) => `/assets/drum-design/keyboard/${file}`;

// Short labels for keyboard: "LO1"-"LO14", "UP1"-"UP10"
const getOrganizeModeLabel = (idx: number): string => {
  const lowerPos = lowerIndices.indexOf(idx);
  if (lowerPos !== -1) {
    return `LO${lowerPos + 1}`;
  }

  const upperPos = upperIndices.indexOf(idx);
  if (upperPos !== -1) {
    return `UP${upperPos + 1}`;
  }

  return `${idx + 1}`; // Fallback
};

// Full labels for sample table: "lower 1"-"lower 14", "upper 1"-"upper 10"
const getOrganizeModeLabelFull = (idx: number): string => {
  const lowerPos = lowerIndices.indexOf(idx);
  if (lowerPos !== -1) {
    return `lower ${lowerPos + 1}`;
  }

  const upperPos = upperIndices.indexOf(idx);
  if (upperPos !== -1) {
    return `upper ${upperPos + 1}`;
  }

  return `${idx + 1}`; // Fallback
};

// Export for use in sample table
export { getOrganizeModeLabel, getOrganizeModeLabelFull };

interface DrumKeyboardProps {
  hidden?: boolean;
  /** The phase of the page. Previews end when it changes. */
  phase?: string;
  onFileUpload?: (index: number, file: File) => void;
  selectedMidiChannel?: number;
  midiState?: WebMidiState;
  onMidiEventExternal?: WebMidiHookReturn['onMidiEvent'];
  isOrganizeMode?: boolean;
  selectedSampleIndex?: number | null;
  onSelectSample?: (index: number) => void;
  onPlaySample?: (index: number) => void;
}

export function DrumKeyboard({
  onFileUpload,
  hidden = false,
  phase,
  selectedMidiChannel,
  midiState: externalMidiState,
  onMidiEventExternal,
  isOrganizeMode = false,
  selectedSampleIndex = null,
  onSelectSample,
  onPlaySample,
}: DrumKeyboardProps = {}) {
  const { state } = useAppContext();
  const [currentOctave, setCurrentOctave] = useState(0);
  const [pressedKeys, setPressedKeys] = useState<Set<string>>(new Set()); // Format: "keyChar:octave" e.g., "A:0", "W:1"

  const fileInputRef = useRef<HTMLInputElement>(null);
  const keyboardRef = useRef<HTMLDivElement>(null);
  const pendingArrowFocus = useRef<number | null>(null);
  const pointerMaps = useRef<{
    activations: Map<number, string>;
    held: Map<number, string>;
  } | null>(null);
  if (pointerMaps.current === null) {
    pointerMaps.current = { activations: new Map(), held: new Map() };
  }
  const { activations: pointerActivations, held: heldPointers } = pointerMaps.current;
  const releasePointer = useCallback(
    (pointerId: number) => {
      const key = heldPointers.get(pointerId);
      heldPointers.delete(pointerId);
      if (key && ![...heldPointers.values()].includes(key)) {
        setPressedKeys((previous) => {
          const next = new Set(previous);
          next.delete(key);
          return next;
        });
      }
    },
    [heldPointers],
  );
  const cancelPointer = useCallback(
    (pointerId: number) => {
      pointerActivations.delete(pointerId);
      releasePointer(pointerId);
    },
    [pointerActivations, releasePointer],
  );
  const resetPointers = useCallback(() => {
    pointerActivations.clear();
    heldPointers.clear();
    setPressedKeys(new Set());
  }, [pointerActivations, heldPointers]);
  const [pendingUploadIndex, setPendingUploadIndex] = useState<number | null>(null);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const { play, stopCurrentPlayback } = useAudioPlayer();
  useEffect(() => stopCurrentPlayback, [phase, stopCurrentPlayback]);
  const internalWebMidi = useWebMidi();
  const onMidiEvent = onMidiEventExternal ?? internalWebMidi.onMidiEvent;
  const midiState = externalMidiState ?? internalWebMidi.state;

  // Scale the complete native-size cap, including SVG layers, rather than distorting assets.
  useEffect(() => {
    const element = keyboardRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      element.style.setProperty('--drum-design-key-scale', String(entry.contentRect.width / 1344));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Detect mobile screen size changes
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Check if MIDI is connected (initialized and has input devices)
  const inputDevices = midiState.devices.filter(
    (device) => device.type === 'input' && device.state === 'connected',
  );
  const isMidiConnected = midiState.isInitialized && inputDevices.length > 0;

  const playSample = useCallback(
    async (index: number) => {
      const sample = state.drumSamples[index];
      if (!sample?.isLoaded || !sample.audioBuffer) {
        return;
      }
      try {
        const started = await play(sample.audioBuffer, {
          inFrame:
            sample.inPoint !== undefined
              ? Math.floor(sample.inPoint * sample.audioBuffer.sampleRate)
              : 0,
          outFrame:
            sample.outPoint !== undefined
              ? Math.floor(sample.outPoint * sample.audioBuffer.sampleRate)
              : sample.audioBuffer.length,
          playbackRate: Math.pow(2, (sample.transpose || 0) / 12),
          gain: sample.gain || 0,
          pan: sample.pan || 0,
          reverse: sample.reverse || false,
        });
        if (started) onPlaySample?.(index);
      } catch (error) {
        console.error('Error playing sample:', error);
      }
    },
    [onPlaySample, play, state.drumSamples],
  );

  const moveSelectionWithArrow = (index: number, key: string) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return false;
    const direction = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
    const target = Math.max(0, Math.min(23, index + direction));
    onSelectSample?.(target);
    pendingArrowFocus.current = target;
    if (isMobile) setCurrentOctave(target >= 12 ? 1 : 0);
    queueMicrotask(() => {
      const button = keyboardRef.current?.querySelector<HTMLButtonElement>(
        `[data-drum-pad="${target}"]`,
      );
      if (button) {
        button.focus();
        pendingArrowFocus.current = null;
      }
    });
    return true;
  };

  useEffect(() => {
    const target = pendingArrowFocus.current;
    if (target === null) return;
    queueMicrotask(() => {
      const button = keyboardRef.current?.querySelector<HTMLButtonElement>(
        `[data-drum-pad="${target}"]`,
      );
      if (button) {
        button.focus();
        pendingArrowFocus.current = null;
      }
    });
  }, [currentOctave, isMobile]);

  const getDrumIdxForKey = useCallback(
    (key: string) => {
      const mapping = drumKeyMap[currentOctave][key as keyof (typeof drumKeyMap)[0]];
      return mapping ? mapping.idx : null;
    },
    [currentOctave],
  );

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && pendingUploadIndex !== null && onFileUpload) {
      onFileUpload(pendingUploadIndex, file);
      setPendingUploadIndex(null);
    }
    // Reset the input value so the same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreKeyboardKeyDown(e)) return;

      const key = e.key.toUpperCase();

      // Handle octave switching
      if (key === bankKeys.lower) {
        setCurrentOctave(0);
        return;
      }
      if (key === bankKeys.upper) {
        setCurrentOctave(1);
        return;
      }

      // Handle sample playback
      const idx = getDrumIdxForKey(key);
      if (idx !== null && state.drumSamples[idx]) {
        playSample(idx);
        setPressedKeys((prev) => new Set(prev).add(`${key}:${currentOctave}`));
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase();
      setPressedKeys((prev) => {
        const newSet = new Set(prev);
        // Remove the key from both octaves since we don't know which one was pressed
        newSet.delete(`${key}:0`);
        newSet.delete(`${key}:1`);
        return newSet;
      });
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
    };
  }, [currentOctave, getDrumIdxForKey, playSample, state.drumSamples]);

  useEffect(() => {
    resetPointers();
  }, [isMobile, hidden, resetPointers]);

  useEffect(() => {
    const endPointer = (event: PointerEvent) => {
      // Pad handlers already released normal pointerup; only off-pad holds remain.
      if (heldPointers.has(event.pointerId)) cancelPointer(event.pointerId);
    };
    window.addEventListener('blur', resetPointers);
    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);
    return () => {
      window.removeEventListener('blur', resetPointers);
      window.removeEventListener('pointerup', endPointer);
      window.removeEventListener('pointercancel', endPointer);
    };
  }, [heldPointers, cancelPointer, resetPointers]);

  // MIDI event handling
  const handleMidiEvent = useCallback(
    (event: MidiEvent) => {
      if (event.type === 'noteon' && event.velocity > 0) {
        const note = event.note;

        // Map MIDI note to drum sample index
        const drumIndex = drumIndexByMidiNote[note] ?? null;
        if (drumIndex !== null) {
          // Determine which octave this note belongs to and switch if needed
          const isUpperOctave = drumIndex >= 12;
          if (isUpperOctave && currentOctave !== 1) {
            setCurrentOctave(1);
          } else if (!isUpperOctave && currentOctave !== 0) {
            setCurrentOctave(0);
          }
          playSample(drumIndex);
          // Add visual feedback by finding the key character and octave
          const keyChar = keyByDrumIndex[drumIndex] ?? null;
          if (keyChar) {
            const keyOctave = isUpperOctave ? 1 : 0;
            setPressedKeys((prev) => new Set([...prev, `${keyChar}:${keyOctave}`]));
          }
        } else {
          // No drum mapping found for note
        }
      } else if (event.type === 'noteoff') {
        const note = event.note;
        const drumIndex = drumIndexByMidiNote[note] ?? null;
        if (drumIndex !== null) {
          const keyChar = keyByDrumIndex[drumIndex] ?? null;
          if (keyChar) {
            const keyOctave = drumIndex >= 12 ? 1 : 0;
            setPressedKeys((prev) => {
              const newSet = new Set(prev);
              newSet.delete(`${keyChar}:${keyOctave}`);
              return newSet;
            });
          }
        }
      }
    },
    [playSample, currentOctave],
  );

  // Set up MIDI event listener - only when drum tab is active
  useEffect(() => {
    // Only set up MIDI listener if drum tab is active
    if (state.currentTab !== 'drum') {
      return;
    }

    if (isMidiConnected && selectedMidiChannel) {
      const cleanup = onMidiEvent(handleMidiEvent, selectedMidiChannel); // Listen on selected channel only

      // Cleanup function
      return () => {
        cleanup();
      };
    } else if (!isMidiConnected) {
      // No MIDI devices connected
    } else if (!selectedMidiChannel) {
      // No MIDI channel selected
    }
  }, [
    isMidiConnected,
    selectedMidiChannel,
    onMidiEvent,
    handleMidiEvent,
    midiState.devices,
    state.currentTab,
  ]);

  // Presentation props only; MIDI notes and computer-key routing stay in drumKeyMap.
  const createKeyProps = (keyChar: string, octave: number) => {
    const mapping = drumKeyMap[octave][keyChar as keyof (typeof drumKeyMap)[0]];
    return {
      keyChar,
      mapping,
      octave,
      isPressed: pressedKeys.has(`${keyChar}:${octave}`),
    };
  };

  const renderPad = ({
    keyChar,
    mapping,
    octave,
    isPressed,
    row,
  }: {
    keyChar: string;
    mapping?: { label: string; idx: number };
    octave: number;
    isPressed: boolean;
    row: (typeof physicalKeyRows)[number]['name'];
  }) => {
    const sample = mapping ? state.drumSamples[mapping.idx] : null;
    const hasContent = Boolean(sample?.isLoaded);
    const isActive = hasContent; // Key is only active when it has content
    const isSelected = Boolean(mapping && selectedSampleIndex === mapping.idx);
    // Phone lower-row keys are too narrow for SELECTED; there the orange key and aria-current carry selection.
    const statusText =
      isSelected && !(isMobile && row === 'lower') ? 'SELECTED' : isActive ? 'LOADED' : 'EMPTY';
    // Repeated EMPTY labels are hidden visually; the text stays in the pad's accessible description.
    const statusId = mapping ? `drum-key-status-${mapping.idx}-${octave}` : undefined;
    const slotLabel = mapping
      ? isOrganizeMode
        ? getOrganizeModeLabel(mapping.idx)
        : mapping.label
      : '—';
    // The loaded sound's own name leads; the pad number and slot abbreviation follow it.
    // Phone upper pads are 48px circles; their sound name stays in the accessible name and the editor heading.
    const soundName =
      hasContent && sample?.name && !(isMobile && row === 'upper')
        ? sample.name.replace(audioExtension, '')
        : null;
    const padTitle = mapping
      ? `Pad ${mapping.idx + 1} · ${hasContent ? sample?.name || 'Loaded' : 'Empty'} · ${slotLabel} · computer key ${keyChar.toUpperCase()}`
      : undefined;

    const lowerPosition = mapping ? lowerIndices.indexOf(mapping.idx) : -1;
    const upperPosition = mapping ? upperIndices.indexOf(mapping.idx) : -1;
    const capPair = designCapPairs[Math.max(0, lowerPosition)];
    const designX =
      lowerPosition >= 0 ? 28 + lowerPosition * 92 : designUpperPositions[upperPosition];
    const designStyle = {
      '--drum-design-key-left': `${(designX / 1344) * 100}%`,
      '--drum-design-key-top': row === 'upper' ? '0%' : `${(92 / 218) * 100}%`,
      '--drum-design-key-ink': lowerPosition >= 7 ? '#141414' : '#f7f7f7',
    } as React.CSSProperties;

    // This function contains the core action for the key
    const handleActivate = () => {
      if (!mapping) return;
      onSelectSample?.(mapping.idx);
      if (isActive) {
        playSample(mapping.idx);
      }
    };

    return (
      <div key={`${octave}-${keyChar}`} className="studio-desktop-pad-slot" style={designStyle}>
        {/* Key button */}
        <button
          type="button"
          // Stable pad identity for the keyboard surface and import targets.
          data-keychar={keyChar}
          data-octave={octave}
          style={{ touchAction: 'none' }}
          onClick={(event) => {
            if (event.button !== 0) return;
            const key = `${keyChar}:${octave}`;
            for (const [pointerId, activatedKey] of pointerActivations) {
              if (activatedKey === key) {
                pointerActivations.delete(pointerId);
                return;
              }
            }
            handleActivate();
          }}
          // --- POINTER EVENTS ---
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            releasePointer(event.pointerId);
            const key = `${keyChar}:${octave}`;
            // Retire abandoned clicks on this pad without affecting held pointers.
            for (const [pointerId, activatedKey] of pointerActivations) {
              if (activatedKey === key && !heldPointers.has(pointerId))
                pointerActivations.delete(pointerId);
            }
            pointerActivations.set(event.pointerId, key);
            heldPointers.set(event.pointerId, key);
            setPressedKeys((previous) => new Set(previous).add(key));
            handleActivate();
          }}
          onPointerUp={(event) => releasePointer(event.pointerId)}
          onPointerCancel={(event) => cancelPointer(event.pointerId)}
          onLostPointerCapture={(event) => {
            // Normal pointerup also loses implicit touch capture, before its click.
            if (heldPointers.has(event.pointerId)) cancelPointer(event.pointerId);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse' && heldPointers.has(event.pointerId))
              cancelPointer(event.pointerId);
          }}
          // --- KEYBOARD EVENTS ---
          onKeyDown={(e) => {
            if (mapping && moveSelectionWithArrow(mapping.idx, e.key)) {
              e.preventDefault();
              return;
            }
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleActivate();
              setPressedKeys((prev) => new Set(prev).add(`${keyChar}:${octave}`));
            }
          }}
          onKeyUp={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setPressedKeys((prev) => {
                const newSet = new Set(prev);
                newSet.delete(`${keyChar}:${octave}`);
                return newSet;
              });
            }
          }}
          // --- DRAG & DROP AND ACCESSIBILITY ---
          tabIndex={0}
          role="button"
          aria-label={
            isMobile && mapping
              ? `Pad ${mapping.idx + 1}, ${mapping.label}${hasContent ? `, ${sample?.name || 'loaded'}` : ', empty'}`
              : `${mapping ? mapping.label : 'Empty'} drum key ${keyChar.toUpperCase()}`
          }
          aria-pressed={isPressed}
          aria-current={isSelected ? 'true' : undefined}
          aria-describedby={soundName ? `${statusId} ${statusId}-sound` : statusId}
          title={padTitle}
          data-audio-import="drum"
          data-drum-pad={mapping?.idx}
          data-pad-state={isActive ? 'loaded' : 'empty'}
          data-pad-selected={isSelected ? 'true' : undefined}
          data-pad-pressed={isPressed ? 'true' : undefined}
          className="studio-drum-pad"
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.dataset.dragOver = 'true';
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            delete e.currentTarget.dataset.dragOver;
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();

            delete e.currentTarget.dataset.dragOver;

            const file = e.dataTransfer.files[0];
            if (file && mapping && onFileUpload) {
              onFileUpload(mapping.idx, file);
            }
          }}
        >
          {!isMobile && (
            <span className="drum-design-cap" aria-hidden="true">
              <span className="drum-design-cap-foot" />
              <span className="drum-design-cap-lip" />
              <span className="drum-design-cap-base" />
              <span className="drum-design-cap-edge" />
              <img className="drum-design-cap-sidewall" alt="" src={capAsset('7c125.svg')} />
              <img className="drum-design-cap-shoulder" alt="" src={capAsset(capPair[0])} />
              <img className="drum-design-cap-face" alt="" src={capAsset(capPair[1])} />
              <img
                className="drum-design-cap-locator"
                alt=""
                src={capAsset(lowerPosition >= 7 ? '39442.svg' : '8dbb3.svg')}
              />
              <span className="drum-design-cap-label">{slotLabel}</span>
            </span>
          )}
          <span className="studio-drum-pad-keychar" aria-hidden="true">
            {keyChar.toUpperCase()}
          </span>
          <strong
            className="studio-drum-pad-name"
            id={mapping ? `drum-key-${mapping.idx}-${octave}` : undefined}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr)',
              minWidth: 0,
              maxWidth: '100%',
              lineHeight: 1.15,
            }}
          >
            {soundName && (
              <span
                id={`${statusId}-sound`}
                className="studio-drum-pad-sound"
                style={{
                  display: 'block',
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {soundName}
              </span>
            )}
            <span
              className="studio-drum-pad-slot"
              style={
                soundName
                  ? { display: 'block', fontSize: '.8em', fontWeight: 500, whiteSpace: 'nowrap' }
                  : { display: 'block', whiteSpace: 'nowrap' }
              }
            >
              {mapping && (
                <span
                  className="studio-drum-pad-number"
                  style={isMobile ? { display: 'block' } : undefined}
                >
                  {mapping.idx + 1}
                  {isMobile ? '' : ' · '}
                </span>
              )}
              {slotLabel}
            </span>
          </strong>
          <small
            className="studio-drum-pad-status"
            id={statusId}
            data-status-quiet={statusText === 'EMPTY' ? 'true' : undefined}
          >
            {statusText}
          </small>
        </button>
      </div>
    );
  };

  const renderPhysicalRows = (octave: number) =>
    physicalKeyRows.map((row) => (
      <div key={row.name} className={`studio-pad-row studio-pad-row--${row.name}`}>
        {row.keys.map((keyChar) =>
          renderPad({ ...createKeyProps(keyChar, octave), row: row.name }),
        )}
      </div>
    ));

  return (
    <div ref={keyboardRef} role="group" aria-label="Drum keyboard" className="studio-drum-keyboard">
      {/* Hidden file input for browsing files */}
      <input
        ref={fileInputRef}
        type="file"
        accept={AUDIO_FILE_ACCEPT}
        style={{ display: 'none' }}
        onChange={handleFileSelect}
      />

      {/* Small screens expose one physical twelve-key bank at a time. */}
      {isMobile ? (
        <div className="studio-mobile-bank studio-drum-pad-tray">
          <div className="studio-mobile-bank-tabs" role="group" aria-label="Drum pad bank">
            {[0, 1].map((bank) => (
              <button
                key={bank}
                type="button"
                aria-pressed={currentOctave === bank}
                onClick={() => {
                  setCurrentOctave(bank);
                  resetPointers();
                }}
              >
                {bank === 0 ? 'Lower pads 1–12' : 'Upper pads 13–24'}
              </button>
            ))}
          </div>
          <div
            className="studio-mobile-pad-grid"
            role="group"
            aria-label={currentOctave === 0 ? 'Lower twelve drum pads' : 'Upper twelve drum pads'}
          >
            {renderPhysicalRows(currentOctave)}
          </div>
        </div>
      ) : (
        <div className="studio-desktop-pad-banks studio-drum-pad-tray">
          {[0, 1].map((octave) => (
            <div
              key={octave}
              role="group"
              aria-label={octave === 0 ? 'Lower octave drum keys' : 'Upper octave drum keys'}
              className="studio-desktop-pad-bank"
              data-active-octave={currentOctave === octave ? 'true' : undefined}
            >
              <p>
                {octave === 0 ? 'Lower pads · 1–12' : 'Upper pads · 13–24'}{' '}
                <span>
                  {currentOctave === octave
                    ? 'Computer keys active'
                    : drumComputerKeyHint.switchBanks}
                </span>
              </p>
              <div className="studio-desktop-pad-grid">{renderPhysicalRows(octave)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
