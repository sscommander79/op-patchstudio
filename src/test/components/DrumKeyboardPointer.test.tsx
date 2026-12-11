import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppContextProvider } from '../../context/AppContext';
import { DrumKeyboardContainer } from '../../components/drum/DrumKeyboardContainer';
import { cookieUtils, COOKIE_KEYS } from '../../utils/cookies';

vi.mock('../../hooks/useAudioPlayer', () => ({ useAudioPlayer: () => ({ play: vi.fn() }) }));
vi.mock('../../hooks/useWebMidi', () => ({
  useWebMidi: () => ({
    onMidiEvent: () => () => {},
    refreshDevices: vi.fn(),
    state: {
      devices: [],
      isInitialized: false,
      isSupported: false,
      isConnecting: false,
      error: null,
    },
  }),
}));

beforeEach(() => cookieUtils.setCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED, 'false', 365));
function keyboard(onSelectSample = vi.fn()) {
  return render(
    <AppContextProvider>
      <DrumKeyboardContainer
        isOrganizeMode={false}
        setIsOrganizeMode={vi.fn()}
        onSelectSample={onSelectSample}
      />
    </AppContextProvider>,
  );
}
function pointer(element: HTMLElement, type: string, pointerType: string) {
  const event = new Event(type, { bubbles: true });
  Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: 1 } });
  fireEvent(element, event);
}

it.each(['mouse', 'touch', 'pen'])(
  'clears a cancelled %s press and accepts the next press',
  (kind) => {
    const select = vi.fn();
    const view = keyboard(select);
    const pad = view.container.querySelector<HTMLButtonElement>('[data-drum-pad="0"]')!;
    pointer(pad, 'pointerdown', kind);
    expect(pad).toHaveAttribute('aria-pressed', 'true');
    expect(select).toHaveBeenCalledTimes(1);
    pointer(pad, 'pointercancel', kind);
    expect(pad).toHaveAttribute('aria-pressed', 'false');
    pointer(pad, 'pointerdown', kind);
    expect(pad).toHaveAttribute('aria-pressed', 'true');
    expect(select).toHaveBeenCalledTimes(2);
    pointer(pad, 'pointerup', kind);
    fireEvent.click(pad);
    expect(pad).toHaveAttribute('aria-pressed', 'false');
    expect(select).toHaveBeenCalledTimes(2);
  },
);

it('reserves touch gestures on the pad area', () => {
  keyboard();
  expect(screen.getByRole('group', { name: 'Drum keyboard' })).toHaveStyle({ touchAction: 'none' });
});

it('pins with sticky positioning, persists the choice and installs no scroll listener', () => {
  const listen = vi.spyOn(window, 'addEventListener');
  const view = keyboard();
  const region = screen.getByRole('region', { name: /Drum pad instrument/ });
  const pin = screen.getByRole('button', { name: 'Pin drum pads to the top of the screen' });
  expect(region).toHaveStyle({ position: 'relative' });
  fireEvent.click(pin);
  expect(pin).toHaveAttribute('aria-pressed', 'true');
  expect(region).toHaveStyle({ position: 'sticky', top: '10px' });
  expect(cookieUtils.getCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED)).toBe('true');
  expect(listen.mock.calls.filter(([event]) => event === 'scroll')).toHaveLength(0);
  view.unmount();
  keyboard();
  expect(screen.getByRole('region', { name: /Drum pad instrument/ })).toHaveStyle({
    position: 'sticky',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Pin drum pads to the top of the screen' }));
  expect(screen.getByRole('region', { name: /Drum pad instrument/ })).toHaveStyle({
    position: 'relative',
  });
  expect(cookieUtils.getCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED)).toBe('false');
  listen.mockRestore();
});
