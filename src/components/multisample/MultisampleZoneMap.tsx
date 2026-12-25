import { useMemo } from 'react';
import type { MultisampleFile } from '../../context/AppContext';
import { midiNoteToString } from '../../utils/audio';
import {
  exportableMultisampleZones,
  multisampleExportRanges,
  validateMultisampleZones,
  zoneConflictMessages,
} from '../../utils/multisampleZones';

/** Read-only export coverage; audition's first-occupant policy must never supply these bars. */
export function MultisampleZoneMap({
  zones,
  mapping,
}: {
  zones: readonly MultisampleFile[];
  mapping: 'C3' | 'C4';
}) {
  const { rows, messages, note } = useMemo(() => {
    const ranges = multisampleExportRanges(zones);
    const conflicts = validateMultisampleZones(zones).conflicts;
    const validRoot = (root: number) => Number.isInteger(root) && root >= 0 && root <= 127;
    const note = (root: number) =>
      validRoot(root) ? midiNoteToString(root, mapping) : String(root);
    const label = (root: number) => `${note(root)} (MIDI ${root})`;
    const sources = exportableMultisampleZones(zones);
    // Match export order; put NaN last and use source order to break every tie.
    const ordered = ranges.length
      ? ranges.map((range) => sources.find((source) => source.index === range.index)!)
      : [...sources].sort((a, b) => {
          const left = a.zone.rootNote;
          const right = b.zone.rootNote;
          if (Number.isNaN(left)) return Number.isNaN(right) ? a.index - b.index : 1;
          if (Number.isNaN(right)) return -1;
          return (left === right ? 0 : left < right ? -1 : 1) || a.index - b.index;
        });
    return {
      note,
      messages: zoneConflictMessages(zones, note),
      rows: ordered.map(({ zone, index }) => ({
        zone,
        index,
        range: ranges.find((range) => range.index === index),
        conflict: conflicts.some((conflict) => conflict.indices.includes(index)),
        rootLabel: validRoot(zone.rootNote)
          ? `Root ${label(zone.rootNote)}`
          : `Root ${String(zone.rootNote)}`,
      })),
    };
  }, [zones, mapping]);

  return (
    <section
      aria-label="Key ranges"
      style={{ color: 'var(--color-text-primary)', padding: '0.5rem 0' }}
    >
      <h3 style={{ fontSize: '0.85rem', margin: '0 0 0.5rem' }}>Key ranges</h3>
      {messages.map((message, index) => (
        <p key={`${index}-${message}`} style={{ color: 'var(--color-text-primary)' }}>
          {message}
        </p>
      ))}
      {rows.length === 0 ? (
        <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
          {zones.length
            ? 'No recording is in the preset. Include one under Advanced.'
            : 'Here you will see which keys play which recording.'}
        </p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '0.75rem' }}>
          {rows.map(({ zone, index, range, conflict, rootLabel }) => (
            <li key={index} style={{ marginTop: '0.35rem', overflowWrap: 'anywhere' }}>
              <span>{zone.name}: </span>
              {range ? (
                <>
                  <span>
                    {note(range.lokey)} – {note(range.hikey)}
                  </span>
                  <div style={{ background: 'var(--color-bg-secondary)', height: '0.35rem' }}>
                    <div
                      aria-hidden="true"
                      data-lokey={range.lokey}
                      data-hikey={range.hikey}
                      style={{
                        height: '100%',
                        marginLeft: `${(range.lokey / 128) * 100}%`,
                        width: `${((range.hikey - range.lokey + 1) / 128) * 100}%`,
                        background: 'var(--color-interactive-focus)',
                      }}
                    />
                  </div>
                </>
              ) : (
                <span>
                  {conflict ? 'Conflict' : 'Export blocked'} · {rootLabel}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
