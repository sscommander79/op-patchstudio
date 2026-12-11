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
  const ranges = multisampleExportRanges(zones);
  const conflicts = validateMultisampleZones(zones).conflicts;
  const note = (root: number) => midiNoteToString(root, mapping);
  const label = (root: number) => `${note(root)} (MIDI ${root})`;
  const sources = exportableMultisampleZones(zones);
  // Successful export is ordered by root; retain that stable order when export is blocked.
  const ordered = ranges.length
    ? ranges.map((range) => sources.find((source) => source.index === range.index)!)
    : [...sources].sort((a, b) => a.zone.rootNote - b.zone.rootNote || a.index - b.index);

  return (
    <section
      aria-label="Export key ranges"
      style={{ color: 'var(--color-text-primary)', padding: '0.5rem 0' }}
    >
      <h3 style={{ fontSize: '0.85rem', margin: '0 0 0.5rem' }}>Export key ranges</h3>
      {zoneConflictMessages(zones, note).map((message) => (
        <p role="alert" key={message} style={{ color: 'var(--color-text-primary)' }}>
          {message}
        </p>
      ))}
      {ordered.length === 0 ? (
        <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
          No exportable sounds. Add or include a sound with audio to see its key range.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: '0.75rem' }}>
          {ordered.map(({ zone, index }) => {
            const range = ranges.find((range) => range.index === index);
            const conflict = conflicts.some((conflict) => conflict.indices.includes(index));
            return (
              <li key={index} style={{ marginTop: '0.35rem', overflowWrap: 'anywhere' }}>
                <span>{zone.name}: </span>
                {range ? (
                  <>
                    <span>
                      {label(range.lokey)} – {label(range.hikey)}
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
                    {conflict ? 'Conflict' : 'Export blocked'} · Root {label(zone.rootNote)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
