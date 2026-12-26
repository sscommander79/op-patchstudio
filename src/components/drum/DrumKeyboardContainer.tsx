import { drumComputerKeyHint } from './drumKeyboardBindings';
import React, { useState, useEffect } from 'react';
import { useAppContext } from '../../context/AppContext';
import { DrumKeyboard } from './DrumKeyboard';
import { EnhancedTooltip } from '../common/EnhancedTooltip';
import { MidiDeviceSelector } from '../common/MidiDeviceSelector';
import { cookieUtils, COOKIE_KEYS } from '../../utils/cookies';
import { useWebMidi } from '../../hooks/useWebMidi';
import type { MidiEvent } from '../../utils/midi';

interface DrumKeyboardContainerProps {
  hidden?: boolean;
  onFileUpload?: (index: number, file: File) => void;
  selectedSampleIndex?: number | null;
  onSelectSample?: (index: number) => void;
}

/**
 * Drum keyboard controls, MIDI connection and persistent native sticky pinning.
 */
export const DrumKeyboardContainer: React.FC<DrumKeyboardContainerProps> = ({
  onFileUpload,
  hidden = false,
  selectedSampleIndex,
  onSelectSample,
}) => {
  const { state, dispatch } = useAppContext();
  const [isTooltipVisible, setIsTooltipVisible] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [selectedMidiChannel, setSelectedMidiChannel] = useState(() => {
    const saved = localStorage.getItem('midi-channel');
    const parsed = saved ? parseInt(saved, 10) : NaN;
    // Clamp to 1-16; if invalid, default to 1
    return parsed >= 1 && parsed <= 16 ? parsed : 1;
  });

  // Persist selected MIDI channel to localStorage whenever it changes
  useEffect(() => {
    if (selectedMidiChannel >= 1 && selectedMidiChannel <= 16) {
      localStorage.setItem('midi-channel', selectedMidiChannel.toString());
    }
  }, [selectedMidiChannel]);

  // The project owns the pin; the cookie only says how the next one starts.
  const { isDrumKeyboardPinned } = state;

  // MIDI event handling
  const { onMidiEvent, state: midiState, refreshDevices } = useWebMidi();
  const [isMidiSelectorVisible, setIsMidiSelectorVisible] = useState(false);

  // Refresh MIDI devices when tab becomes visible (helps with device detection)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden && midiState.isInitialized) {
        refreshDevices();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [midiState.isInitialized, refreshDevices]);

  // Function to hide MIDI selector
  const hideMidiSelector = () => {
    setIsMidiSelectorVisible(false);
    const midiSelector = document.querySelector('.midi-device-selector') as HTMLElement;
    if (midiSelector) {
      midiSelector.style.display = 'none';
    }
  };

  // Listen for MIDI note events and hide selector. Listens again when a device comes or goes, because
  // a listener only hears the devices that were there when it began.
  useEffect(() => {
    const handleMidiNote = (event: MidiEvent) => {
      if (event.type === 'noteon' && event.velocity > 0) {
        // Hide MIDI selector and collapse panel when a note is played
        hideMidiSelector();
      }
    };

    const cleanup = onMidiEvent(handleMidiNote);
    return () => cleanup();
  }, [onMidiEvent, midiState.devices]);

  // Indices 24+ hold the unassigned review tray, which is not a pad.
  const loadedSamplesCount = state.drumSamples
    .slice(0, 24)
    .filter((sample) => sample && sample.isLoaded).length;

  const togglePin = () => {
    dispatch({ type: 'TOGGLE_DRUM_KEYBOARD_PIN' });
  };

  // Save pin state to cookie
  useEffect(() => {
    try {
      cookieUtils.setCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED, isDrumKeyboardPinned.toString(), 365);
    } catch (error) {
      console.warn('Failed to save drum keyboard pin state to cookie:', error);
    }
  }, [isDrumKeyboardPinned]);

  const iconSize = '18px';

  const tooltipContent = isMobile ? (
    <>
      <h3>Keyboard controls</h3>
      <p>
        <strong>Load:</strong> select an empty pad, then use Add sounds nearby.
      </p>
      <p>
        <strong>Play:</strong> tap a pad to play its sound.
      </p>
      <p>
        <strong>Pin:</strong> use the pin button to keep the pads at the top of the screen.
      </p>
    </>
  ) : (
    <>
      <h3>Keyboard controls</h3>
      <p>
        <strong>Load:</strong> select an empty pad and use Add sounds, or drag audio directly onto a
        pad.
      </p>
      {/* Key names come from the drum keyboard's own bindings, which differ from the multisample keyboard. */}
      <p>
        <strong>Play:</strong> computer keys{' '}
        <strong>{drumComputerKeyHint.lowerRow.join(' ')}</strong> play the lower row of pads and{' '}
        <strong>{drumComputerKeyHint.upperRow.join(' ')}</strong> play the upper row.{' '}
        {drumComputerKeyHint.switchBanks}: <strong>{drumComputerKeyHint.bankKeys.lower}</strong> for
        pads 1–12, <strong>{drumComputerKeyHint.bankKeys.upper}</strong> for pads 13–24.
      </p>
      <p>
        <strong>Pin:</strong> use the pin button to keep the pads at the top of the screen.
      </p>
    </>
  );

  // Add resize listener for mobile detection
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Close tooltip when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('[data-tooltip]')) {
        setIsTooltipVisible(false);
      }
    };

    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  return (
    <div
      hidden={hidden}
      className={`virtual-midi-keyboard studio-performance-surface studio-drum-surface ${isDrumKeyboardPinned ? 'pinned' : ''}`}
      role="region"
      aria-label={`Drum pad instrument, ${loadedSamplesCount} of 24 loaded`}
      style={{
        position: isDrumKeyboardPinned ? 'sticky' : 'relative',
        top: isDrumKeyboardPinned ? '10px' : undefined,
        zIndex: isDrumKeyboardPinned ? 1000 : undefined,
      }}
    >
      {/* Header */}
      <div className="studio-performance-header">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
          <h3>Drum pads</h3>
          <EnhancedTooltip isVisible={isTooltipVisible} content={tooltipContent}>
            <button
              type="button"
              aria-label="Keyboard controls help"
              aria-expanded={isTooltipVisible}
              style={{
                display: 'flex',
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'inherit',
                cursor: 'help',
              }}
              onClick={(e) => {
                e.stopPropagation();
                setIsTooltipVisible(!isTooltipVisible);
              }}
              onMouseEnter={() => setIsTooltipVisible(true)}
              onMouseLeave={() => setIsTooltipVisible(false)}
            >
              <i
                aria-hidden="true"
                className="fas fa-question-circle"
                style={{
                  fontSize: iconSize,
                  color: 'var(--color-text-secondary)',
                  cursor: 'help',
                }}
              />
            </button>
          </EnhancedTooltip>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            fontSize: '0.875rem',
            color: 'var(--color-text-secondary)',
          }}
        >
          {!isMobile && (
            <>
              <button
                onClick={() => {
                  setIsMidiSelectorVisible(!isMidiSelectorVisible);
                  const midiSelector = document.querySelector(
                    '.midi-device-selector',
                  ) as HTMLElement;
                  if (midiSelector) {
                    midiSelector.style.display = isMidiSelectorVisible ? 'none' : 'block';
                  }
                }}
                style={{
                  background: isMidiSelectorVisible
                    ? 'var(--studio-system-graphite)'
                    : 'var(--color-bg-secondary)',
                  border: '1px solid var(--color-border-medium)',
                  cursor: 'pointer',
                  padding: '0.25rem 0.5rem',
                  borderRadius: '3px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  fontSize: '0.875rem',
                  color: isMidiSelectorVisible
                    ? 'var(--studio-system-panel)'
                    : 'var(--color-text-primary)',
                  transition: 'all 0.2s ease',
                  fontFamily: '"Montserrat", "Arial", sans-serif',
                  fontWeight: 500,
                  minHeight: '32px',
                }}
                type="button"
                title="connect midi devices"
                aria-expanded={isMidiSelectorVisible}
              >
                <i aria-hidden="true" className="fas fa-plug" style={{ fontSize: '0.75rem' }}></i>
                <span>MIDI</span>
              </button>
            </>
          )}
          <button
            onClick={togglePin}
            className="pin-button"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 4,
              borderRadius: 4,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s ease',
            }}
            type="button"
            aria-label="Pin drum pads to the top of the screen"
            aria-pressed={isDrumKeyboardPinned}
            title={isDrumKeyboardPinned ? 'Unpin keyboard' : 'Pin keyboard to top'}
          >
            <i
              aria-hidden="true"
              className="fas fa-thumbtack"
              style={{
                fontSize: iconSize,
              }}
            ></i>
          </button>
        </div>
      </div>

      {/* MIDI Device Selector (Hidden by default) */}
      <div
        className="midi-device-selector"
        style={{
          display: isMidiSelectorVisible ? 'block' : 'none',
          padding: '0.75rem 1rem',
          backgroundColor: 'var(--color-bg-primary)',
          borderBottom: '1px solid var(--color-border-light)',
        }}
      >
        <MidiDeviceSelector
          key={midiState.devices.length.toString()}
          onChannelChange={(channel) => {
            setSelectedMidiChannel(channel);
            // localStorage update handled in effect
          }}
          showInputsOnly
        />
      </div>

      {/* Keyboard */}
      <DrumKeyboard
        hidden={hidden}
        onFileUpload={onFileUpload}
        selectedMidiChannel={selectedMidiChannel}
        midiState={midiState}
        onMidiEventExternal={onMidiEvent}
        selectedSampleIndex={selectedSampleIndex}
        onSelectSample={onSelectSample}
      />
    </div>
  );
};
