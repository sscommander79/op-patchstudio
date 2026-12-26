import type { ReactNode } from 'react';

/** One closed line for the settings that a first good result does not need. It tells what is not standard. */
export function AdvancedSection({
  changed,
  onClosed,
  children,
}: {
  /** How many of the settings in it are not standard. */
  changed: number;
  onClosed?: () => void;
  children: ReactNode;
}) {
  return (
    <details
      className="studio-advanced"
      data-advanced
      onToggle={({ currentTarget }) => {
        if (!currentTarget.open) onClosed?.();
      }}
    >
      <summary>
        Advanced <small>{changed ? `${changed} changed` : 'standard settings'}</small>
      </summary>
      {children}
    </details>
  );
}
