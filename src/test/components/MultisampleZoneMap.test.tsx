import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MultisampleZoneMap } from '../../components/multisample/MultisampleZoneMap';
import { multisampleExportRanges } from '../../utils/multisampleZones';
import { midiNoteToString } from '../../utils/audio';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';

const source = (root: number, index: number) => duplicateZone(`source-${index}.wav`, root);

describe('Export key ranges map', () => {
  it.each([
    ['gaps', [84, 36, 60]],
    ['adjacent zones', [61, 60]],
    ['single zone', [60]],
  ])('renders the exact export ranges for %s in export order', (_name, roots) => {
    const zones = roots.map(source);
    render(<MultisampleZoneMap zones={zones} mapping="C3" />);
    const region = screen.getByRole('region', { name: 'Export key ranges' });
    const rows = within(region).getAllByRole('listitem');
    const ranges = multisampleExportRanges(zones);
    expect(rows).toHaveLength(ranges.length);
    ranges.forEach((range, index) => {
      expect(rows[index]).toHaveTextContent(zones[range.index].name);
      expect(rows[index]).toHaveTextContent(
        `${midiNoteToString(range.lokey)} (MIDI ${range.lokey}) – ${midiNoteToString(range.hikey)} (MIDI ${range.hikey})`,
      );
      const bar = rows[index].querySelector('[data-lokey]')!;
      expect(bar).toHaveAttribute('data-lokey', String(range.lokey));
      expect(bar).toHaveAttribute('data-hikey', String(range.hikey));
      expect(bar).toHaveAttribute('aria-hidden', 'true');
      expect(bar).toHaveStyle({
        marginLeft: `${(range.lokey / 128) * 100}%`,
        width: `${((range.hikey - range.lokey + 1) / 128) * 100}%`,
      });
    });
  });

  it('keeps every exportable source visible for an N5 duplicate-root conflict, with no bars', () => {
    const zones = [source(72, 0), source(60, 1), source(60, 2)];
    render(<MultisampleZoneMap zones={zones} mapping="C3" />);
    const region = screen.getByRole('region', { name: 'Export key ranges' });
    expect(multisampleExportRanges(zones)).toEqual([]);
    const rows = within(region).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    for (const name of ['source-1.wav', 'source-2.wav']) {
      const row = rows.find((row) => row.textContent?.includes(name))!;
      expect(row).toHaveTextContent('Conflict');
      expect(row).toHaveTextContent('C3 (MIDI 60)');
    }
    expect(rows.find((row) => row.textContent?.includes('source-0.wav'))).toHaveTextContent(
      'Export blocked',
    );
    expect(region.querySelectorAll('[data-lokey]')).toHaveLength(0);
    expect(within(region).getByRole('alert')).toHaveTextContent(
      'Root-note conflict at C3 (MIDI 60)',
    );
    expect(within(region).getByRole('alert')).toHaveTextContent('source-1.wav, source-2.wav');
  });

  it('omits excluded and audio-less sources and derives the remaining coverage from export', () => {
    const zones = [
      source(60, 0),
      { ...source(72, 1), included: false },
      { ...source(84, 2), audioBuffer: null },
    ];
    render(<MultisampleZoneMap zones={zones} mapping="C4" />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem')).toHaveTextContent('C-1 (MIDI 0) – G9 (MIDI 127)');
    expect(screen.queryByText('source-1.wav')).not.toBeInTheDocument();
    expect(screen.queryByText('source-2.wav')).not.toBeInTheDocument();
    expect(multisampleExportRanges(zones)[0]).toMatchObject({ lokey: 0, hikey: 127 });
  });

  it('shows an explicit empty state', () => {
    render(<MultisampleZoneMap zones={[]} mapping="C3" />);
    expect(screen.getByRole('region', { name: 'Export key ranges' })).toHaveTextContent(
      'No exportable sounds. Add or include a sound with audio to see its key range.',
    );
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });
});
