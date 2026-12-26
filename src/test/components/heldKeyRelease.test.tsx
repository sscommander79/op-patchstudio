import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VirtualMidiKeyboard } from '../../components/multisample/VirtualMidiKeyboard';
import { DrumKeyboardContainer } from '../../components/drum/DrumKeyboardContainer';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import type { MidiDevice, MidiEvent } from '../../utils/midi';

type Listener = { callback: (event: MidiEvent) => void; channel?: number; inputs: string[] };
const midi = vi.hoisted(() => ({
  listeners: new Set<Listener>(),
  state: {} as { devices: MidiDevice[]; isInitialized: boolean; isSupported: boolean },
  onMidiEvent: (callback: Listener['callback'], channel?: number) => {
    // As the library does it: only the inputs of this moment are listened to.
    const inputs = midi.state.devices.map(({ id }) => id);
    const listener = { callback, channel, inputs };
    midi.listeners.add(listener);
    return () => void midi.listeners.delete(listener);
  },
  refreshDevices: () => {},
}));
vi.mock('../../hooks/useWebMidi', () => ({
  useWebMidi: () => ({
    onMidiEvent: midi.onMidiEvent,
    refreshDevices: midi.refreshDevices,
    initialize: vi.fn(),
    state: midi.state,
  }),
}));
Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });

const device = (id: string): MidiDevice => ({
  id,
  name: id,
  manufacturer: 'test',
  type: 'input',
  state: 'connected',
});
const connect = (...ids: string[]) => {
  midi.state = { isSupported: true, isInitialized: true, devices: ids.map(device) };
};
const send = (
  type: 'noteon' | 'noteoff',
  note: number,
  velocity = 100,
  channel = 1,
  inputId = 'keys',
) =>
  act(() => {
    for (const listener of [...midi.listeners])
      if ((listener.channel ?? channel) === channel && listener.inputs.includes(inputId))
        listener.callback({ type, note, velocity, channel, inputId, timestamp: 0 });
  });

/** The held voices, as the tool has them: each start adds one, a release ends all of its note. */
let voices: number[] = [];
const play = vi.fn((note: number) => void voices.push(note));
const release = vi.fn((note: number) => {
  voices = voices.filter((voice) => voice !== note);
});
const released = () => release.mock.calls.map(([note]) => note);
const keyboard = (
  assignedNotes: number[],
  isActive = true,
  // A new function at every render, as when the zones change.
  onKeyRelease: (note: number) => void = (note) => release(note),
  beside: ReactNode = null,
) => (
  <AppContextProvider>
    {beside}
    <VirtualMidiKeyboard
      assignedNotes={assignedNotes}
      onKeyClick={play}
      onKeyRelease={onKeyRelease}
      isActive={isActive}
      isPinned={false}
      onTogglePin={() => {}}
    />
  </AppContextProvider>
);

beforeEach(() => {
  voices = [];
  midi.listeners.clear();
  connect('keys');
  play.mockClear();
  release.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('a note that a MIDI device holds', () => {
  it('is released by its note-off when its zone is gone', () => {
    const view = render(keyboard([60, 62]));
    send('noteon', 60);
    view.rerender(keyboard([62]));
    expect(released()).toEqual([]);
    send('noteoff', 60);
    expect(play.mock.calls).toEqual([[60]]);
    expect(released()).toEqual([60]);
  });

  it('is released by a note-on without velocity as well', () => {
    const view = render(keyboard([60]));
    send('noteon', 60);
    view.rerender(keyboard([]));
    send('noteon', 60, 0);
    expect(released()).toEqual([60]);
  });

  it('is released when another channel is chosen, for its note-off is not heard there', () => {
    render(keyboard([60, 62]));
    send('noteon', 60);
    fireEvent.click(screen.getByTitle('connect midi devices'));
    fireEvent.change(screen.getByRole('combobox', { name: 'MIDI audition channel' }), {
      target: { value: '2' },
    });
    expect(released()).toEqual([60]);
    send('noteoff', 60);
    send('noteon', 62, 100, 2);
    send('noteoff', 62, 0, 2);
    expect(released()).toEqual([60, 62]);
  });

  it.each([
    ['its only device', ['keys'], []],
    ['one of two devices', ['keys', 'pads'], ['pads']],
  ])('is released when %s is unplugged', (_name, before, after) => {
    connect(...before);
    const view = render(keyboard([60]));
    send('noteon', 60);
    connect(...after);
    view.rerender(keyboard([60]));
    expect(released()).toEqual([60]);
  });

  it('goes on when another device is plugged in', () => {
    const view = render(keyboard([60]));
    send('noteon', 60);
    connect('keys', 'pads');
    view.rerender(keyboard([60]));
    expect(released()).toEqual([]);
    send('noteoff', 60);
    expect(released()).toEqual([60]);
  });

  const from = (inputId: string, type: 'noteon' | 'noteoff', note: number) =>
    send(type, note, 100, 1, inputId);

  it('is left alone when another device is unplugged', () => {
    connect('keys', 'pads');
    const view = render(keyboard([60, 62]));
    from('keys', 'noteon', 60);
    from('pads', 'noteon', 62);
    connect('keys');
    view.rerender(keyboard([60, 62]));
    expect(released()).toEqual([62]);
    from('keys', 'noteoff', 60);
    expect(released()).toEqual([62, 60]);
  });

  it.each(['lets go', 'is unplugged'])(
    'sounds until the last device that holds it %s',
    (ending) => {
      connect('keys', 'pads');
      const view = render(keyboard([60]));
      from('keys', 'noteon', 60);
      from('pads', 'noteon', 60);
      from('pads', 'noteoff', 60);
      expect(voices).toEqual([60]);
      from('pads', 'noteon', 60);
      connect('keys');
      view.rerender(keyboard([60]));
      expect(voices).toEqual([60]);
      const before = release.mock.calls.length;
      if (ending === 'lets go') from('keys', 'noteoff', 60);
      else {
        connect();
        view.rerender(keyboard([60]));
      }
      expect(voices).toEqual([]);
      expect(released().slice(before)).toEqual([60]);
    },
  );

  it('has one voice however often another device plays it', () => {
    connect('keys', 'pads');
    render(keyboard([60, 62]));
    from('keys', 'noteon', 62);
    from('keys', 'noteon', 60);
    for (let tap = 1; tap <= 4; tap += 1) {
      from('pads', 'noteon', 60);
      expect(play).toHaveBeenCalledTimes(2 + tap);
      expect(voices).toEqual([62, 60]);
      from('pads', 'noteoff', 60);
      expect(voices).toEqual([62, 60]);
    }
    from('keys', 'noteoff', 60);
    expect(voices).toEqual([62]);
  });

  it('has one voice when its device plays it again without a note-off', () => {
    render(keyboard([60]));
    for (let start = 1; start <= 3; start += 1) {
      send('noteon', 60);
      expect(play).toHaveBeenCalledTimes(start);
      expect(voices).toEqual([60]);
    }
    send('noteoff', 60);
    expect(voices).toEqual([]);
  });

  // There the player keeps its one voice at a new start. Released before, it would fade away.
  it('is not released by a new start in legato', () => {
    const Legato = () => {
      const { dispatch } = useAppContext();
      return (
        <button onClick={() => dispatch({ type: 'SET_MULTISAMPLE_PLAYMODE', payload: 'legato' })}>
          legato
        </button>
      );
    };
    connect('keys', 'pads');
    render(keyboard([60], true, release, <Legato />));
    fireEvent.click(screen.getByRole('button', { name: 'legato' }));
    from('keys', 'noteon', 60);
    from('pads', 'noteon', 60);
    from('pads', 'noteoff', 60);
    expect(play).toHaveBeenCalledTimes(2);
    expect(released()).toEqual([]);
    from('keys', 'noteoff', 60);
    expect(released()).toEqual([60]);
  });

  it('can come from a device that is plugged in later, while another one holds a note', () => {
    // Nothing but the devices changes.
    const zones = [60, 62];
    const view = render(keyboard(zones, true, release));
    from('keys', 'noteon', 60);
    connect('keys', 'pads');
    view.rerender(keyboard(zones, true, release));
    from('pads', 'noteon', 62);
    expect(play.mock.calls).toEqual([[60], [62]]);
    from('pads', 'noteoff', 62);
    expect(released()).toEqual([62]);
    from('keys', 'noteoff', 60);
    expect(released()).toEqual([62, 60]);
  });

  it.each(['deactivate', 'unmount'])('is released on %s', (reason) => {
    const view = render(keyboard([60]));
    send('noteon', 60);
    if (reason === 'unmount') view.unmount();
    else view.rerender(keyboard([60], false));
    expect(released()).toEqual([60]);
  });

  it('is left alone by the note-off of a key that started nothing', () => {
    const view = render(keyboard([60]));
    send('noteon', 62);
    view.rerender(keyboard([60, 62]));
    send('noteoff', 62);
    expect(released()).toEqual([]);
  });
});

describe('the drum pads', () => {
  it('hear a device that is plugged in later, and its note closes the MIDI devices', () => {
    const pads = () => (
      <AppContextProvider>
        <DrumKeyboardContainer />
      </AppContextProvider>
    );
    connect();
    const view = render(pads()),
      kick = screen.getByRole('button', { name: /KD1/ }),
      devices = screen.getByRole('button', { name: 'MIDI' });
    fireEvent.click(devices);
    for (const plugged of [['keys'], ['keys', 'late']]) {
      connect(...plugged);
      view.rerender(pads());
    }
    send('noteon', 53, 100, 1, 'late');
    expect(kick).toHaveAttribute('aria-pressed', 'true');
    expect(devices).toHaveAttribute('aria-expanded', 'false');
    send('noteoff', 53, 0, 1, 'late');
    expect(kick).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('a note that a computer key holds', () => {
  it('is released when Option has turned the key into another letter', () => {
    render(keyboard([72, 74]));
    fireEvent.keyDown(document, { key: 'a', code: 'KeyA' });
    fireEvent.keyUp(document, { key: 'å', code: 'KeyA', altKey: true });
    expect(released()).toEqual([72]);
    fireEvent.keyDown(document, { key: 'a', code: 'KeyA' });
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('is released with Command, which keeps the key-up of other keys to itself', () => {
    render(keyboard([72, 74]));
    fireEvent.keyDown(document, { key: 'a', code: 'KeyA' });
    fireEvent.keyDown(document, { key: 'Meta', code: 'MetaLeft', metaKey: true });
    expect(released()).toEqual([]);
    fireEvent.keyUp(document, { key: 'Meta', code: 'MetaLeft' });
    expect(released()).toEqual([72]);
  });

  it.each(['Enter', ' '])('is released with Command on a focused key that %j holds', (name) => {
    render(keyboard([72, 74]));
    const key = screen.getByRole('button', { name: 'MIDI note 72, loaded' });
    fireEvent.keyDown(key, { key: name });
    fireEvent.keyDown(key, { key: 'Meta', code: 'MetaLeft', metaKey: true });
    expect(released()).toEqual([]);
    fireEvent.keyUp(key, { key: 'Meta', code: 'MetaLeft' });
    expect(released()).toEqual([72]);
    fireEvent.keyDown(key, { key: name });
    fireEvent.keyUp(key, { key: name });
    expect(play.mock.calls).toEqual([[72], [72]]);
    expect(released()).toEqual([72, 72]);
  });

  it('is released when its zone is gone', () => {
    const view = render(keyboard([72]));
    fireEvent.keyDown(document, { key: 'a', code: 'KeyA' });
    view.rerender(keyboard([]));
    fireEvent.keyUp(document, { key: 'a', code: 'KeyA' });
    expect(released()).toEqual([72]);
  });
});

describe('notes that fingers hold', () => {
  const key = (note: number) => screen.getByRole('button', { name: new RegExp(`note ${note},`) });

  it('are each released by their own finger', () => {
    render(keyboard([60, 64, 67]));
    for (const note of [60, 64, 67]) fireEvent.touchStart(key(note));
    expect(play.mock.calls).toEqual([[60], [64], [67]]);
    fireEvent.touchEnd(key(60));
    expect(released()).toEqual([60]);
    fireEvent.touchCancel(key(67));
    fireEvent.touchEnd(key(64));
    expect(released()).toEqual([60, 67, 64]);
  });

  it('are released when the zone is gone, and all of them when the window is left', () => {
    const view = render(keyboard([60, 64, 67]));
    for (const note of [60, 64, 67]) fireEvent.touchStart(key(note));
    view.rerender(keyboard([64, 67]));
    fireEvent.touchEnd(key(60));
    expect(released()).toEqual([60]);
    fireEvent.blur(window);
    expect(released()).toEqual([60, 64, 67]);
  });
});
