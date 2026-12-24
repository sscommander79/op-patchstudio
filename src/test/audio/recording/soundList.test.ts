import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadSoundList,
  newSoundList,
  nextRow,
  planOf,
  soundRow,
  storeSoundList,
  withUnsaved,
  type SoundList,
} from '../../../audio/recording/soundList';

const row = (name: string, program = '1') => soundRow({ name, program });
const list = (values: Partial<SoundList>): SoundList => ({ ...newSoundList(), ...values });
const names = ({ rows }: SoundList) => rows.map(({ name }) => name);

describe('the list of sounds as it is typed', () => {
  it('makes no number of what is none', () => {
    const plan = (program: string, loading = '2', bankMsb = '') =>
      planOf(list({ loading, banks: true, rows: [soundRow({ name: 'A', program, bankMsb })] }));
    for (const text of ['', ' ', '1.5', '-1', '1e1', '0x1', 'one'])
      expect(plan(text), text).toMatchObject({ sounds: [{ program: NaN }] });
    expect(plan(' 12 ')).toMatchObject({ sounds: [{ program: 12 }] });
    expect(plan('1', '')).toMatchObject({ loadingSeconds: NaN });
    expect(plan('1', '0,5')).toMatchObject({ loadingSeconds: 0.5 });
    expect(plan('1', '2', 'x')).toMatchObject({ sounds: [{ bankMsb: NaN }] });
    // An empty bank is one that nobody wants, and not bank 0.
    expect(plan('1')).toEqual({ changeBy: 'program', loadingSeconds: 2, sounds: [{ name: 'A', program: 1 }] }); // prettier-ignore
  });

  it('sends banks and programs only when they were chosen', () => {
    const rows = [soundRow({ name: 'A', program: '1', bankMsb: '3' })];
    expect(planOf(list({ rows }))).toMatchObject({ sounds: [{ name: 'A', program: 1 }] });
    expect(planOf(list({ rows }))).not.toHaveProperty('sounds.0.bankMsb');
    expect(planOf(list({ rows, banks: true }))).toHaveProperty('sounds.0.bankMsb', 3);
    expect(planOf(list({ rows, changeBy: 'hand' }))).toEqual({
      changeBy: 'hand',
      sounds: [{ name: 'A' }],
    });
  });

  it('goes on with the next program, and with none after the last', () => {
    expect(nextRow([row('A', '7')]).program).toBe('8');
    expect(nextRow([row('A', '128')]).program).toBe('');
    expect(nextRow([row('A', 'x')]).program).toBe('');
  });
});

describe('bringing back the sounds that were not saved', () => {
  const [bass, lead, pad] = [row('Bass', '1'), row('Lead', '2'), row('Pad', '3')],
    ran = [bass, lead, pad],
    onlyFirst = (index: number) => index === 0;

  it('leaves out what was saved', () => {
    expect(names(withUnsaved(list({ rows: ran }), ran, onlyFirst))).toEqual(['Lead', 'Pad']);
  });

  it('keeps what was typed since then, and what was removed comes back', () => {
    const rows = [{ ...bass, name: 'Bass soft' }, { ...pad, program: '9' }, row('New'), row(' ')],
      next = withUnsaved(list({ rows }), ran, onlyFirst);
    expect(names(next)).toEqual(['Lead', 'Pad', 'Bass soft', 'New']);
    expect(next.rows[1].program).toBe('9');
    expect(withUnsaved(next, ran, onlyFirst).rows).toEqual(next.rows);
  });

  it('keeps a new row that has numbers but no name yet', () => {
    const blank = nextRow(ran),
      typed = { ...nextRow([...ran, blank]), program: '77' },
      bank = { ...nextRow([...ran, blank, typed]), bankLsb: '3' },
      cleared = { ...nextRow(ran), program: '' };
    expect(blank.program).toBe('4');
    const { rows } = withUnsaved(
      list({ rows: [...ran, blank, typed, bank, cleared] }),
      ran,
      onlyFirst,
    );
    expect(rows.map(({ name, program, bankLsb }) => [name, program, bankLsb])).toEqual([
      ['Lead', '2', ''],
      ['Pad', '3', ''],
      ['', '77', ''],
      ['', '78', '3'],
    ]);
  });

  it('keeps a saved row without its name only when a number was typed since then', () => {
    const rows = [{ ...bass, name: '' }, lead, pad];
    expect(names(withUnsaved(list({ rows }), ran, onlyFirst))).toEqual(['Lead', 'Pad']);
    rows[0].program = '9';
    expect(names(withUnsaved(list({ rows }), ran, onlyFirst))).toEqual(['Lead', 'Pad', '']);
  });

  it('always has places for two', () => {
    expect(names(withUnsaved(list({ rows: ran }), ran, (index) => index < 2))).toEqual(['Pad', '']);
  });
});

describe('remembering the list', () => {
  let stored: string | null;
  beforeEach(() => {
    stored = null;
    vi.mocked(localStorage.getItem).mockImplementation(() => stored);
    vi.mocked(localStorage.setItem).mockImplementation((_, value) => {
      stored = value;
    });
  });
  afterEach(() => {
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.setItem).mockReset();
  });

  it('gives back what was stored, also what cannot be used yet', () => {
    const typed = list({ changeBy: 'hand', loading: '', rows: [row('Bass', 'x'), row('')] });
    storeSoundList(typed);
    const loaded = loadSoundList();
    expect(loaded).toMatchObject({ changeBy: 'hand', loading: '', banks: false });
    expect(loaded.rows.map(({ name, program }) => [name, program])).toEqual([
      ['Bass', 'x'],
      ['', '1'],
    ]);
  });

  it('makes a usable list of anything', () => {
    for (const text of ['', '{', '5', '{"rows":5}', '{"rows":[]}', '{"rows":[null,{"name":5}]}']) {
      stored = text;
      expect(loadSoundList().rows, text).toHaveLength(2);
      expect(names(loadSoundList()), text).toEqual(['', '']);
    }
    stored = JSON.stringify({ rows: Array.from({ length: 99 }, () => ({ name: 'A' })) });
    expect(loadSoundList().rows).toHaveLength(16);
  });
});
