import { PresetCheckerAction } from '../common/PresetCheckerAction';
import React, { useState, useEffect, useRef } from 'react';
import { useAppContext } from '../../context/AppContext';
import type { AppAction, AppState } from '../../context/AppContext';
import { Select, SelectItem, Toggle, Slider } from '@carbon/react';
import { ADSREnvelope } from '../common/ADSREnvelope';
import { useProjectEditGesture } from '../../hooks/useProjectEditGesture';

// ADSR Presets for different instrument types (copied from ADSREnvelope component)
const ADSR_PRESETS = {
  bass: {
    amp: { attack: 1000, decay: 12000, sustain: 28000, release: 15000 },
    filter: { attack: 0, decay: 8000, sustain: 20000, release: 12000 },
  },
  pad: {
    amp: { attack: 15000, decay: 20000, sustain: 30000, release: 25000 },
    filter: { attack: 4000, decay: 15000, sustain: 25000, release: 20000 },
  },
  keys: {
    amp: { attack: 500, decay: 6000, sustain: 22000, release: 12000 },
    filter: { attack: 0, decay: 5000, sustain: 18000, release: 10000 },
  },
  pluck: {
    amp: { attack: 0, decay: 2000, sustain: 8000, release: 5000 },
    filter: { attack: 0, decay: 3000, sustain: 12000, release: 8000 },
  },
  lead: {
    amp: { attack: 800, decay: 8000, sustain: 20000, release: 12000 },
    filter: { attack: 0, decay: 6000, sustain: 18000, release: 10000 },
  },
  sustain: {
    amp: { attack: 0, decay: 0, sustain: 32767, release: 0 },
    filter: { attack: 0, decay: 0, sustain: 32767, release: 0 },
  },
};

interface MultisampleAdvancedSettings {
  playmode: 'poly' | 'mono' | 'legato';
  loopEnabled: boolean;
  loopOnRelease: boolean;
  transpose: number; // -36 to +36
  velocitySensitivity: number; // 0-100%
  volume: number; // 0-100%
  width: number; // 0-100%
  highpass: number; // 0-100%
  portamentoType: 'linear' | 'exponential';
  portamentoAmount: number; // 0-100%
  tuningRoot: number; // 0-11 (C to B)
  ampEnvelope: {
    attack: number; // 0-32767
    decay: number; // 0-32767
    sustain: number; // 0-32767
    release: number; // 0-32767
  };
  filterEnvelope: {
    attack: number; // 0-32767
    decay: number; // 0-32767
    sustain: number; // 0-32767
    release: number; // 0-32767
  };
}

// Function to create true default settings (non-random, consistent values)
const createTrueDefaultSettings = (): MultisampleAdvancedSettings => {
  return {
    playmode: 'poly',
    loopEnabled: true,
    loopOnRelease: true,
    transpose: 0,
    velocitySensitivity: 20,
    volume: 69,
    width: 0,
    highpass: 0,
    portamentoType: 'linear',
    portamentoAmount: 0,
    tuningRoot: 0, // C
    ampEnvelope: ADSR_PRESETS.keys.amp, // Use consistent 'keys' preset as default
    filterEnvelope: ADSR_PRESETS.keys.filter,
  };
};

type ScalarSettingKey = Exclude<
  keyof MultisampleAdvancedSettings,
  'ampEnvelope' | 'filterEnvelope'
>;
type CompatibleActionType<Value> = AppAction extends infer Action
  ? Action extends { type: infer Type; payload: infer Payload }
    ? [Value] extends [Payload]
      ? [Payload] extends [Value]
        ? Type
        : never
      : never
    : never
  : never;

const SETTING_ACTION_TYPES = {
  playmode: 'SET_MULTISAMPLE_PLAYMODE',
  loopEnabled: 'SET_MULTISAMPLE_LOOP_ENABLED',
  loopOnRelease: 'SET_MULTISAMPLE_LOOP_ON_RELEASE',
  transpose: 'SET_MULTISAMPLE_TRANSPOSE',
  velocitySensitivity: 'SET_MULTISAMPLE_VELOCITY_SENSITIVITY',
  volume: 'SET_MULTISAMPLE_VOLUME',
  width: 'SET_MULTISAMPLE_WIDTH',
  highpass: 'SET_MULTISAMPLE_HIGHPASS',
  portamentoType: 'SET_MULTISAMPLE_PORTAMENTO_TYPE',
  portamentoAmount: 'SET_MULTISAMPLE_PORTAMENTO_AMOUNT',
  tuningRoot: 'SET_MULTISAMPLE_TUNING_ROOT',
} as const satisfies {
  [K in ScalarSettingKey]: CompatibleActionType<MultisampleAdvancedSettings[K]>;
};
type ScalarSettingAction<K extends ScalarSettingKey> = Extract<
  AppAction,
  { type: (typeof SETTING_ACTION_TYPES)[K] }
>;

export function MultisamplePresetSettings({
  showLoopSwitch = true,
}: { showLoopSwitch?: boolean } = {}) {
  const { state, dispatch, importPresetFile } = useAppContext();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const transposeGesture = useProjectEditGesture('multisample-preset-transpose');
  const widthGesture = useProjectEditGesture('multisample-preset-width');
  const highpassGesture = useProjectEditGesture('multisample-preset-highpass');
  const velocityGesture = useProjectEditGesture('multisample-preset-velocity');
  const volumeGesture = useProjectEditGesture('multisample-preset-volume');
  const portamentoGesture = useProjectEditGesture('multisample-preset-portamento');
  const [isMobile, setIsMobile] = useState(false);

  // Context is the source of truth, including after Undo and preset import.
  const settings = state.multisampleSettings;

  const [expandedSections, setExpandedSections] = useState({
    basic: true,
    sound: false,
    envelopes: true,
  });

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };

    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Carbon can echo onChange when a controlled value synchronizes from context.
  const setSetting = <K extends ScalarSettingKey>(
    key: K,
    value: NoInfer<MultisampleAdvancedSettings[K]>,
  ) => {
    if (settings[key] === value) return;
    // The map and key-specific payload preserve the action discriminant;
    // TypeScript cannot retain that correlation while constructing a generic object.
    dispatch({ type: SETTING_ACTION_TYPES[key], payload: value } as ScalarSettingAction<K>);
  };

  const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Reset the input so the same file can be selected again
    event.target.value = '';

    if (!importPresetFile) throw new Error('Preset import is unavailable');
    await importPresetFile(file, 'multisample');
  };

  const handleReset = () => {
    const resetSettings = createTrueDefaultSettings();
    dispatchResetBatch(resetSettings);
  };

  // Reset is one history entry, built only from explicit defaults.
  const dispatchResetBatch = (defaults: MultisampleAdvancedSettings) => {
    const actions: AppAction[] = [
      { type: 'SET_MULTISAMPLE_PLAYMODE', payload: defaults.playmode },
      { type: 'SET_MULTISAMPLE_TRANSPOSE', payload: defaults.transpose },
      {
        type: 'SET_MULTISAMPLE_VELOCITY_SENSITIVITY',
        payload: defaults.velocitySensitivity,
      },
      { type: 'SET_MULTISAMPLE_VOLUME', payload: defaults.volume },
      { type: 'SET_MULTISAMPLE_WIDTH', payload: defaults.width },
      { type: 'SET_MULTISAMPLE_HIGHPASS', payload: defaults.highpass },
      { type: 'SET_MULTISAMPLE_PORTAMENTO_TYPE', payload: defaults.portamentoType },
      { type: 'SET_MULTISAMPLE_PORTAMENTO_AMOUNT', payload: defaults.portamentoAmount },
      { type: 'SET_MULTISAMPLE_TUNING_ROOT', payload: defaults.tuningRoot },
      { type: 'SET_MULTISAMPLE_AMP_ENVELOPE', payload: defaults.ampEnvelope },
      { type: 'SET_MULTISAMPLE_FILTER_ENVELOPE', payload: defaults.filterEnvelope },
      { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: defaults.loopEnabled },
      { type: 'SET_MULTISAMPLE_LOOP_ON_RELEASE', payload: defaults.loopOnRelease },
    ];
    dispatch({ type: 'BATCH_EDIT', payload: actions });
  };

  const updateAmpEnvelope = (envelope: MultisampleAdvancedSettings['ampEnvelope']) => {
    dispatch({ type: 'SET_MULTISAMPLE_AMP_ENVELOPE', payload: envelope });
  };

  const updateFilterEnvelope = (envelope: MultisampleAdvancedSettings['filterEnvelope']) => {
    dispatch({ type: 'SET_MULTISAMPLE_FILTER_ENVELOPE', payload: envelope });
  };

  const updateEnvelopes = (
    ampEnvelope: MultisampleAdvancedSettings['ampEnvelope'],
    filterEnvelope: MultisampleAdvancedSettings['filterEnvelope'],
  ) => {
    dispatch({
      type: 'BATCH_EDIT',
      payload: [
        { type: 'SET_MULTISAMPLE_AMP_ENVELOPE', payload: ampEnvelope },
        { type: 'SET_MULTISAMPLE_FILTER_ENVELOPE', payload: filterEnvelope },
      ],
    });
  };

  const toggleSection = (section: keyof typeof expandedSections) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  // Get true default settings for comparison
  const trueDefaults = createTrueDefaultSettings();

  // Check if any settings have changed from their true default values
  const hasPresetChanges =
    // Check non-envelope settings against true defaults
    settings.playmode !== trueDefaults.playmode ||
    settings.loopEnabled !== trueDefaults.loopEnabled ||
    settings.loopOnRelease !== trueDefaults.loopOnRelease ||
    settings.transpose !== trueDefaults.transpose ||
    settings.velocitySensitivity !== trueDefaults.velocitySensitivity ||
    settings.volume !== trueDefaults.volume ||
    settings.width !== trueDefaults.width ||
    settings.highpass !== trueDefaults.highpass ||
    settings.portamentoType !== trueDefaults.portamentoType ||
    settings.portamentoAmount !== trueDefaults.portamentoAmount ||
    settings.tuningRoot !== trueDefaults.tuningRoot ||
    // Check envelope settings against true defaults
    settings.ampEnvelope.attack !== trueDefaults.ampEnvelope.attack ||
    settings.ampEnvelope.decay !== trueDefaults.ampEnvelope.decay ||
    settings.ampEnvelope.sustain !== trueDefaults.ampEnvelope.sustain ||
    settings.ampEnvelope.release !== trueDefaults.ampEnvelope.release ||
    settings.filterEnvelope.attack !== trueDefaults.filterEnvelope.attack ||
    settings.filterEnvelope.decay !== trueDefaults.filterEnvelope.decay ||
    settings.filterEnvelope.sustain !== trueDefaults.filterEnvelope.sustain ||
    settings.filterEnvelope.release !== trueDefaults.filterEnvelope.release;

  return (
    <div
      className="studio-settings-panel"
      style={{
        background: 'var(--color-bg-primary)',
        borderRadius: '15px',
        boxShadow: '0 2px 8px var(--color-shadow-primary)',
        border: '1px solid var(--color-border-subtle)',
        overflow: 'hidden',
        marginBottom: '1rem',
      }}
    >
      {/* Header */}
      <div
        className="studio-settings-panel-header"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: isMobile ? '0.5rem 1rem 0.5rem 1rem' : '0.7rem 1rem 0.5rem 1rem',
          borderBottom: '1px solid var(--color-border-medium)',
          backgroundColor: 'var(--color-bg-secondary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
          <h3
            style={{
              margin: 0,
              color: 'var(--color-text-primary)',
              fontSize: '1.25rem',
              fontWeight: 300,
            }}
          >
            preset settings
          </h3>
        </div>
      </div>

      {/* Content */}
      <div
        style={{
          padding: isMobile ? '1rem' : '2rem',
        }}
      >
        {/* Settings Grid */}
        <div style={{ display: 'grid', gap: '1rem' }}>
          {/* Essential Settings */}
          <section
            className="studio-settings-section"
            style={{
              border: '1px solid var(--color-border-light)',
              borderRadius: '6px',
              marginBottom: '0.75rem',
              overflow: 'hidden',
              background: 'var(--color-bg-primary)',
            }}
          >
            {/* Header */}
            <div
              className="studio-settings-section-header"
              role="button"
              tabIndex={0}
              aria-label="Basic settings"
              aria-expanded={expandedSections.basic}
              onKeyDown={(event) => {
                if (event.key !== ' ' && event.key !== 'Enter') return;
                event.preventDefault();
                if (!event.repeat) toggleSection('basic');
              }}
              onClick={() => toggleSection('basic')}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '1rem 1.25rem',
                background: 'var(--color-bg-secondary)',
                cursor: 'pointer',
                userSelect: 'none',
                borderBottom: expandedSections.basic
                  ? '1px solid var(--color-border-light)'
                  : 'none',
                transition: 'background 0.2s',
                borderRadius: '6px 6px 0 0',
                overflow: 'hidden',
              }}
            >
              <h4
                style={{
                  margin: 0,
                  color: 'var(--color-text-primary)',
                  fontWeight: '500',
                  fontSize: '1rem',
                  letterSpacing: '0.01em',
                }}
              >
                basic
              </h4>
              <i
                className="fas fa-chevron-right"
                style={{
                  color: 'var(--color-text-secondary)',
                  fontSize: '1rem',
                  transition: 'transform 0.2s cubic-bezier(0.4,0,0.2,1)',
                  transform: expandedSections.basic ? 'rotate(90deg)' : 'rotate(0deg)',
                }}
              />
            </div>
            {/* Content */}
            {expandedSections.basic && (
              <div style={{ padding: '1.25rem' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)',
                    gap: isMobile ? '1.5rem' : '2rem',
                    alignItems: 'start',
                    justifyContent: isMobile ? 'center' : 'start',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isMobile ? 'center' : 'flex-start',
                      textAlign: isMobile ? 'center' : 'left',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      playmode
                    </label>
                    <div
                      className="studio-settings-select"
                      style={{ width: '100%', maxWidth: '150px' }}
                    >
                      <Select
                        id="playmode"
                        labelText=""
                        value={settings.playmode}
                        onChange={(e) =>
                          setSetting(
                            'playmode',
                            e.target.value as AppState['multisampleSettings']['playmode'],
                          )
                        }
                        size="sm"
                      >
                        <SelectItem value="poly" text="poly" />
                        <SelectItem value="mono" text="mono" />
                        <SelectItem value="legato" text="legato" />
                      </Select>
                    </div>
                  </div>

                  {showLoopSwitch && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: isMobile ? 'center' : 'flex-start',
                        textAlign: isMobile ? 'center' : 'left',
                      }}
                    >
                      <label
                        style={{
                          display: 'block',
                          marginBottom: '0.5rem',
                          fontWeight: '500',
                          fontSize: '0.875rem',
                          color: 'var(--color-text-primary)',
                        }}
                      >
                        loop enabled
                      </label>
                      <div style={{ padding: '4px' }}>
                        <Toggle
                          id="multisample-loop-enabled"
                          labelA="off"
                          labelB="on"
                          toggled={settings.loopEnabled}
                          onToggle={(checked) => setSetting('loopEnabled', checked)}
                          size="sm"
                        />
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isMobile ? 'center' : 'flex-start',
                      textAlign: isMobile ? 'center' : 'left',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      loop on release
                    </label>
                    <div style={{ padding: '4px' }}>
                      <Toggle
                        id="multisample-loop-onrelease"
                        labelA="off"
                        labelB="on"
                        toggled={settings.loopOnRelease}
                        onToggle={(checked) => setSetting('loopOnRelease', checked)}
                        size="sm"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Advanced Settings */}
          <section
            className="studio-settings-section"
            style={{
              border: '1px solid var(--color-border-light)',
              borderRadius: '6px',
              marginBottom: '0.75rem',
              overflow: 'hidden',
              background: 'var(--color-bg-primary)',
            }}
          >
            {/* Header */}
            <div
              className="studio-settings-section-header"
              role="button"
              tabIndex={0}
              aria-label="Advanced settings"
              aria-expanded={expandedSections.sound}
              onKeyDown={(event) => {
                if (event.key !== ' ' && event.key !== 'Enter') return;
                event.preventDefault();
                if (!event.repeat) toggleSection('sound');
              }}
              onClick={() => toggleSection('sound')}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '1rem 1.25rem',
                background: 'var(--color-bg-secondary)',
                cursor: 'pointer',
                userSelect: 'none',
                borderBottom: expandedSections.sound
                  ? '1px solid var(--color-border-light)'
                  : 'none',
                transition: 'background 0.2s',
                borderRadius: '6px 6px 0 0',
                overflow: 'hidden',
              }}
            >
              <h4
                style={{
                  margin: 0,
                  color: 'var(--color-text-primary)',
                  fontWeight: '500',
                  fontSize: '1rem',
                  letterSpacing: '0.01em',
                }}
              >
                advanced
              </h4>
              <i
                className="fas fa-chevron-right"
                style={{
                  color: 'var(--color-text-secondary)',
                  fontSize: '1rem',
                  transition: 'transform 0.2s cubic-bezier(0.4,0,0.2,1)',
                  transform: expandedSections.sound ? 'rotate(90deg)' : 'rotate(0deg)',
                }}
              />
            </div>
            {/* Content */}
            {expandedSections.sound && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr',
                  gap: isMobile ? '1.5rem' : '2rem',
                  padding: '1rem',
                  backgroundColor: 'var(--color-bg-primary)',
                  width: '100%',
                  boxSizing: 'border-box',
                  overflowX: 'auto',
                }}
              >
                {/* Row 1: Tuning root + Transpose */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    gap: isMobile ? '0.5rem' : '2rem',
                    alignItems: 'flex-start',
                  }}
                >
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      tuning root
                    </label>
                    <div className="studio-settings-select" style={{ maxWidth: '150px' }}>
                      <Select
                        id="tuning-root"
                        labelText=""
                        value={settings.tuningRoot.toString()}
                        onChange={(e) => setSetting('tuningRoot', parseInt(e.target.value))}
                        size="sm"
                      >
                        {noteNames.map((note, index) => (
                          <SelectItem key={index} value={index.toString()} text={note} />
                        ))}
                      </Select>
                    </div>
                  </div>
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      paddingLeft: isMobile ? 0 : '0.5rem',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      transpose: {settings.transpose}
                    </label>
                    <Slider
                      id="multisample-transpose"
                      min={-36}
                      max={36}
                      step={1}
                      value={settings.transpose}
                      onChange={({ value }) => setSetting('transpose', value)}
                      onRelease={transposeGesture.end}
                      onKeyUp={transposeGesture.end}
                      onBlur={transposeGesture.end}
                      {...transposeGesture.sliderProps}
                      hideTextInput
                    />
                  </div>
                </div>

                {/* Row 2: Width + Highpass */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    gap: isMobile ? '0.5rem' : '2rem',
                    alignItems: 'flex-start',
                  }}
                >
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      width: {settings.width}%
                    </label>
                    <Slider
                      id="multisample-width"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.width}
                      onChange={({ value }) => setSetting('width', value)}
                      onRelease={widthGesture.end}
                      onKeyUp={widthGesture.end}
                      onBlur={widthGesture.end}
                      {...widthGesture.sliderProps}
                      hideTextInput
                    />
                  </div>
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      paddingLeft: isMobile ? 0 : '0.5rem',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      highpass: {settings.highpass}%
                    </label>
                    <Slider
                      id="multisample-highpass"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.highpass}
                      onChange={({ value }) => setSetting('highpass', value)}
                      onRelease={highpassGesture.end}
                      onKeyUp={highpassGesture.end}
                      onBlur={highpassGesture.end}
                      {...highpassGesture.sliderProps}
                      hideTextInput
                    />
                  </div>
                </div>

                {/* Row 3: Velocity Sensitivity + Volume */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    gap: isMobile ? '0.5rem' : '2rem',
                    alignItems: 'flex-start',
                  }}
                >
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      velocity sensitivity: {settings.velocitySensitivity}%
                    </label>
                    <Slider
                      id="multisample-velocity-sensitivity"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.velocitySensitivity}
                      onChange={({ value }) => setSetting('velocitySensitivity', value)}
                      onRelease={velocityGesture.end}
                      onKeyUp={velocityGesture.end}
                      onBlur={velocityGesture.end}
                      {...velocityGesture.sliderProps}
                      hideTextInput
                    />
                  </div>
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      paddingLeft: isMobile ? 0 : '0.5rem',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      volume: {settings.volume}%
                    </label>
                    <Slider
                      id="multisample-volume"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.volume}
                      onChange={({ value }) => setSetting('volume', value)}
                      onRelease={volumeGesture.end}
                      onKeyUp={volumeGesture.end}
                      onBlur={volumeGesture.end}
                      {...volumeGesture.sliderProps}
                      hideTextInput
                    />
                  </div>
                </div>

                {/* Row 4: Portamento Type + Amount */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    gap: isMobile ? '0.5rem' : '2rem',
                    alignItems: 'flex-start',
                  }}
                >
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      portamento type
                    </label>
                    <div className="studio-settings-select" style={{ maxWidth: '150px' }}>
                      <Select
                        id="portamento-type"
                        labelText=""
                        value={settings.portamentoType}
                        onChange={(e) =>
                          setSetting(
                            'portamentoType',
                            e.target.value as AppState['multisampleSettings']['portamentoType'],
                          )
                        }
                        size="sm"
                      >
                        <SelectItem value="linear" text="linear" />
                        <SelectItem value="exponential" text="exponential" />
                      </Select>
                    </div>
                  </div>
                  <div
                    className="studio-settings-control"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      paddingLeft: isMobile ? 0 : '0.5rem',
                    }}
                  >
                    <label
                      style={{
                        display: 'block',
                        marginBottom: '0.5rem',
                        fontWeight: '500',
                        fontSize: '0.875rem',
                        color: 'var(--color-text-primary)',
                      }}
                    >
                      portamento amount: {settings.portamentoAmount}%
                    </label>
                    <Slider
                      id="multisample-portamento-amount"
                      min={0}
                      max={100}
                      step={1}
                      value={settings.portamentoAmount}
                      onChange={({ value }) => setSetting('portamentoAmount', value)}
                      onRelease={portamentoGesture.end}
                      onKeyUp={portamentoGesture.end}
                      onBlur={portamentoGesture.end}
                      {...portamentoGesture.sliderProps}
                      hideTextInput
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Envelopes and Filters */}
          <section
            className="studio-settings-section"
            style={{
              border: '1px solid var(--color-border-light)',
              borderRadius: '6px',
              marginBottom: '0.75rem',
              overflow: 'hidden',
              background: 'var(--color-bg-primary)',
            }}
          >
            {/* Header */}
            <div
              className="studio-settings-section-header"
              role="button"
              tabIndex={0}
              aria-label="Envelopes and filters"
              aria-expanded={expandedSections.envelopes}
              onKeyDown={(event) => {
                if (event.key !== ' ' && event.key !== 'Enter') return;
                event.preventDefault();
                if (!event.repeat) toggleSection('envelopes');
              }}
              onClick={() => toggleSection('envelopes')}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '1rem 1.25rem',
                background: 'var(--color-bg-secondary)',
                cursor: 'pointer',
                userSelect: 'none',
                borderBottom: expandedSections.envelopes
                  ? '1px solid var(--color-border-light)'
                  : 'none',
                transition: 'background 0.2s',
                borderRadius: '6px 6px 0 0',
                overflow: 'hidden',
              }}
            >
              <h4
                style={{
                  margin: 0,
                  color: 'var(--color-text-primary)',
                  fontWeight: '500',
                  fontSize: '1rem',
                  letterSpacing: '0.01em',
                }}
              >
                envelopes and filters
              </h4>
              <i
                className="fas fa-chevron-right"
                style={{
                  color: 'var(--color-text-secondary)',
                  fontSize: '1rem',
                  transition: 'transform 0.2s cubic-bezier(0.4,0,0.2,1)',
                  transform: expandedSections.envelopes ? 'rotate(90deg)' : 'rotate(0deg)',
                }}
              />
            </div>
            {/* Content */}
            {expandedSections.envelopes && (
              <div
                className="studio-settings-section-body"
                style={{
                  display: 'flex',
                  flexDirection: isMobile ? 'column' : 'row',
                  gap: isMobile ? '1.5rem' : '3rem',
                  padding: '1rem',
                  border: '1px solid var(--color-border-light)',
                }}
              >
                {/* Envelopes */}
                <div
                  style={{
                    flex: isMobile ? '1' : '1 1 50%',
                    minWidth: 0,
                  }}
                >
                  <ADSREnvelope
                    ampEnvelope={settings.ampEnvelope}
                    filterEnvelope={settings.filterEnvelope}
                    onAmpEnvelopeChange={updateAmpEnvelope}
                    onFilterEnvelopeChange={updateFilterEnvelope}
                    onEnvelopesChange={updateEnvelopes}
                  />
                </div>

                {/* Filter type/cutoff are not editable here; the filter envelope beside this note is exported. */}
                <p
                  data-filter-note="true"
                  style={{
                    flex: isMobile ? '1' : '1 1 50%',
                    minWidth: 0,
                    margin: 0,
                    fontSize: '0.875rem',
                    lineHeight: 1.5,
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  The amp and filter envelopes are saved in the exported preset. Filter type and
                  cutoff cannot be edited here yet.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Action Buttons at Bottom */}
        <div
          style={{
            display: 'flex',
            gap: '1rem',
            justifyContent: isMobile ? 'center' : 'flex-end',
            flexDirection: isMobile ? 'column' : 'row',
            marginTop: '1.5rem',
            paddingTop: '1.5rem',
            borderTop: '1px solid var(--color-border-light)',
          }}
        >
          <button
            onClick={handleReset}
            disabled={!hasPresetChanges}
            style={{
              minHeight: '44px',
              minWidth: '44px',
              padding: '0.75rem 1.5rem',
              border: '1px solid var(--color-interactive-focus-ring)',
              borderRadius: '6px',
              backgroundColor: 'var(--color-bg-primary)',
              color: hasPresetChanges
                ? 'var(--color-interactive-secondary)'
                : 'var(--color-border-medium)',
              fontSize: '0.9rem',
              fontWeight: '500',
              cursor: hasPresetChanges ? 'pointer' : 'not-allowed',
              transition: 'all 0.2s ease',
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.75rem',
              opacity: hasPresetChanges ? 1 : 0.6,
              width: isMobile ? '100%' : 'auto',
            }}
            onMouseEnter={(e) => {
              if (hasPresetChanges) {
                e.currentTarget.style.backgroundColor = 'var(--color-bg-secondary)';
                e.currentTarget.style.borderColor = 'var(--color-border-medium)';
                e.currentTarget.style.color = 'var(--color-interactive-dark)';
              }
            }}
            onMouseLeave={(e) => {
              if (hasPresetChanges) {
                e.currentTarget.style.backgroundColor = 'var(--color-bg-primary)';
                e.currentTarget.style.borderColor = 'var(--color-interactive-focus-ring)';
                e.currentTarget.style.color = 'var(--color-interactive-secondary)';
              }
            }}
          >
            <i className="fas fa-undo" style={{ fontSize: '1rem' }}></i>
            reset settings
          </button>
          <button
            onClick={handleImportClick}
            style={{
              minHeight: '44px',
              minWidth: '44px',
              padding: '0.75rem 1.5rem',
              border: 'none',
              borderRadius: '6px',
              backgroundColor: 'var(--color-interactive-focus)',
              color: 'var(--studio-accent-text)',
              fontSize: '0.9rem',
              fontWeight: '500',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              fontFamily: 'inherit',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.75rem',
              width: isMobile ? '100%' : 'auto',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--color-interactive-dark)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--color-interactive-focus)';
            }}
          >
            <i className="fas fa-upload" style={{ fontSize: '1rem' }}></i>
            import patch.json
          </button>
            <PresetCheckerAction />
        </div>

        <input
          ref={fileInputRef}
          type="file"
          aria-label="choose multisample patch settings"
          accept=".json"
          onChange={handleFileImport}
          style={{ display: 'none' }}
        />
      </div>

      {/* Slider Styling */}
      <style>{`
        /* Loop toggles: Carbon's own track tokens are not themed here, so off/on read from studio tokens. */
        [id^="multisample-loop-"] .cds--toggle__switch {
          background-color: var(--color-text-secondary) !important;
        }
        [id^="multisample-loop-"] .cds--toggle__switch--checked {
          background-color: var(--color-text-primary) !important;
        }
        [id^="multisample-loop-"] .cds--toggle__switch::before {
          background-color: var(--color-bg-primary) !important;
        }
        [id^="multisample-loop-"] .cds--toggle__check {
          fill: var(--color-text-primary) !important;
        }
        [id^="multisample-loop-"] .cds--toggle__text {
          color: var(--color-text-primary) !important;
        }
        #multisample-transpose .cds--slider__track,
        #multisample-velocity-sensitivity .cds--slider__track,
        #multisample-volume .cds--slider__track,
        #multisample-width .cds--slider__track,
        #multisample-highpass .cds--slider__track,
        #multisample-portamento-amount .cds--slider__track {
          background: linear-gradient(to right, var(--color-bg-slider-track) 0%, var(--color-interactive-secondary) 100%) !important;
        }
        #multisample-transpose .cds--slider__filled-track,
        #multisample-velocity-sensitivity .cds--slider__filled-track,
        #multisample-volume .cds--slider__filled-track,
        #multisample-width .cds--slider__filled-track,
        #multisample-highpass .cds--slider__filled-track,
        #multisample-portamento-amount .cds--slider__filled-track {
          background: var(--color-interactive-dark) !important;
        }
        #multisample-transpose .cds--slider__thumb,
        #multisample-velocity-sensitivity .cds--slider__thumb,
        #multisample-volume .cds--slider__thumb,
        #multisample-width .cds--slider__thumb,
        #multisample-highpass .cds--slider__thumb,
        #multisample-portamento-amount .cds--slider__thumb {
          background: var(--color-interactive-dark) !important;
          border: 2px solid var(--color-interactive-dark) !important;
        }
        #multisample-transpose .cds--slider__thumb:hover,
        #multisample-velocity-sensitivity .cds--slider__thumb:hover,
        #multisample-volume .cds--slider__thumb:hover,
        #multisample-width .cds--slider__thumb:hover,
        #multisample-highpass .cds--slider__thumb:hover,
        #multisample-portamento-amount .cds--slider__thumb:hover {
          background: var(--color-text-primary) !important;
          border-color: var(--color-text-primary) !important;
        }
      `}</style>
    </div>
  );
}
