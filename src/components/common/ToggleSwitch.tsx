interface ToggleSwitchProps {
  leftLabel: string;
  rightLabel: string;
  isRight: boolean;
  onToggle: () => void;
  disabled?: boolean;
}

export function ToggleSwitch({
  leftLabel,
  rightLabel,
  isRight,
  onToggle,
  disabled = false,
}: ToggleSwitchProps) {
  // Exact match to amp/filter toggle for md size
  const knobLeft = isRight ? 19 : 3;

  // Colors to match amp/filter toggle
  const activeColor = 'var(--studio-text, var(--color-text-primary))';
  const inactiveColor = 'var(--studio-muted, var(--color-text-secondary))';
  // Track and knob follow the theme; a fixed #393939 track vanished on dark panels.
  const pillBg = activeColor;
  const knobBg = 'var(--studio-panel, var(--color-bg-primary))';

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <span
        style={{
          fontSize: '0.875rem',
          fontWeight: 400,
          color: !isRight ? activeColor : inactiveColor,
          userSelect: 'none',
          letterSpacing: 0,
        }}
      >
        {leftLabel}
      </span>
      <div
        role="switch"
        tabIndex={disabled ? -1 : 0}
        aria-label={rightLabel}
        aria-checked={isRight}
        aria-disabled={disabled}
        onKeyDown={(event) => {
          if (disabled || (event.key !== ' ' && event.key !== 'Enter')) return;
          event.preventDefault();
          if (!event.repeat) onToggle();
        }}
        onClick={disabled ? undefined : onToggle}
        className="studio-toggle-switch"
        // On a phone it takes the room of a finger, and what is drawn keeps its size in the middle.
        style={{
          display: 'grid',
          placeItems: 'center',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <div
          style={{
            width: '32px',
            height: '16px',
            backgroundColor: pillBg,
            borderRadius: '8px',
            position: 'relative',
            transition: 'all 0.2s ease',
          }}
        >
          <div
            style={{
              width: '10px',
              height: '10px',
              backgroundColor: knobBg,
              borderRadius: '50%',
              position: 'absolute',
              top: '3px',
              left: `${knobLeft}px`,
              transition: 'left 0.2s ease',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.3)',
            }}
          />
        </div>
      </div>
      <span
        style={{
          fontSize: '0.875rem',
          fontWeight: 400,
          color: isRight ? activeColor : inactiveColor,
          userSelect: 'none',
          letterSpacing: 0,
        }}
      >
        {rightLabel}
      </span>
    </div>
  );
}
