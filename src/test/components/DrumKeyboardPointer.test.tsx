import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { DrumKeyboardContainer } from '../../components/drum/DrumKeyboardContainer';
import { cookieUtils, COOKIE_KEYS } from '../../utils/cookies';

const { play } = vi.hoisted(() => ({ play: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../hooks/useAudioPlayer', () => ({ useAudioPlayer: () => ({ play }) }));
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
beforeEach(() => {
  cookieUtils.setCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED, 'false', 365);
  play.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function LoadPads() {
  const { dispatch } = useAppContext();
  return (
    <button
      onClick={() => {
        for (const index of [0, 2]) {
          const audioBuffer = new AudioContext().createBuffer(1, 8, 8000);
          dispatch({
            type: 'LOAD_DRUM_SAMPLE',
            payload: {
              index,
              file: new File(['pad'], `pad-${index}.wav`),
              audioBuffer,
              metadata: {
                format: 'wav',
                audioBuffer,
                duration: audioBuffer.duration,
                sampleRate: 8000,
                bitDepth: 16,
                channels: 1,
                isFloat: false,
                fileSize: 3,
                midiNote: 60,
                loopStart: 0,
                loopEnd: 0,
                hasLoopData: false,
              },
            },
          });
        }
      }}
    >
      Load test pads
    </button>
  );
}
function keyboard(onSelectSample = vi.fn()) {
  const view = render(
    <AppContextProvider>
      <LoadPads />
      <DrumKeyboardContainer
        isOrganizeMode={false}
        setIsOrganizeMode={vi.fn()}
        onSelectSample={onSelectSample}
      />
    </AppContextProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Load test pads' }));
  return view;
}
function pad(name = 'KD1') {
  return screen.getByRole('button', { name: new RegExp(`^${name} drum key`) });
}
function pointer(
  element: HTMLElement,
  type: string,
  pointerType = 'touch',
  pointerId = 1,
  button = 0,
) {
  const event = new MouseEvent(type, { bubbles: true, button });
  Object.defineProperties(event, {
    pointerType: { value: pointerType },
    pointerId: { value: pointerId },
  });
  fireEvent(element, event);
}
function click(element: HTMLElement) {
  fireEvent.click(element, { detail: 1 });
}

it.each(['mouse', 'touch', 'pen'])(
  'clears a cancelled %s press and accepts the next press',
  (kind) => {
    const select = vi.fn();
    keyboard(select);
    const key = pad();
    pointer(key, 'pointerdown', kind);
    expect(key).toHaveAttribute('aria-pressed', 'true');
    expect(select).toHaveBeenCalledTimes(1);
    pointer(key, 'pointercancel', kind);
    expect(key).toHaveAttribute('aria-pressed', 'false');
    pointer(key, 'pointerdown', kind);
    expect(key).toHaveAttribute('aria-pressed', 'true');
    expect(select).toHaveBeenCalledTimes(2);
    pointer(key, 'pointerup', kind);
    click(key);
    expect(key).toHaveAttribute('aria-pressed', 'false');
    expect(select).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenCalledTimes(2);
  },
);
it('reserves touch gestures on pads only, leaving the group at its default', () => {
  keyboard();
  expect(pad().style.touchAction).toBe('none');
  expect(screen.getByRole('group', { name: 'Drum keyboard' }).getAttribute('style')).toBeNull();
});
it.each(['touch', 'pen'])('plays a long %s hold exactly once without a time window', (kind) => {
  vi.useFakeTimers();
  keyboard();
  const key = pad();
  pointer(key, 'pointerdown', kind);
  vi.advanceTimersByTime(1500);
  pointer(key, 'pointerup', kind);
  click(key);
  expect(play).toHaveBeenCalledTimes(1);
  expect(key).toHaveAttribute('aria-pressed', 'false');
});
it('plays two simultaneous pointers on different pads exactly once each', () => {
  keyboard();
  const first = pad(),
    second = pad('SD1');
  pointer(first, 'pointerdown', 'touch', 11);
  pointer(second, 'pointerdown', 'touch', 22);
  pointer(first, 'pointerup', 'touch', 11);
  pointer(second, 'pointerup', 'touch', 22);
  click(first);
  click(second);
  expect(play).toHaveBeenCalledTimes(2);
});
it.each(['pointercancel', 'lostpointercapture'])(
  '%s clears only its pointer and preserves the other guard',
  (event) => {
    keyboard();
    const first = pad(),
      second = pad('SD1');
    pointer(first, 'pointerdown', 'touch', 11);
    pointer(second, 'pointerdown', 'touch', 22);
    pointer(first, event, 'touch', 11);
    expect(first).toHaveAttribute('aria-pressed', 'false');
    expect(second).toHaveAttribute('aria-pressed', 'true');
    pointer(second, 'pointerup', 'touch', 22);
    click(second);
    expect(play).toHaveBeenCalledTimes(2);
    pointer(first, 'pointerdown', 'touch', 33);
    pointer(first, 'pointerup', 'touch', 33);
    click(first);
    expect(play).toHaveBeenCalledTimes(3);
  },
);
it('preserves the released pointer guard through automatic capture loss before click', () => {
  keyboard();
  const key = pad();
  pointer(key, 'pointerdown');
  pointer(key, 'pointerup');
  pointer(key, 'lostpointercapture');
  click(key);
  expect(play).toHaveBeenCalledTimes(1);
});
it.each(['mouse', 'pen'])('ignores non-primary %s buttons', (kind) => {
  keyboard();
  const key = pad();
  pointer(key, 'pointerdown', kind, 7, 2);
  pointer(key, 'pointerup', kind, 7, 2);
  expect(play).not.toHaveBeenCalled();
  expect(key).toHaveAttribute('aria-pressed', 'false');
});
it.each(['{Enter}', ' '])('activates a keyboard %s press once', async (key) => {
  keyboard();
  pad().focus();
  await userEvent.keyboard(key);
  expect(play).toHaveBeenCalledTimes(1);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
});
it('activates assistive clicks with no pointerdown exactly once', () => {
  keyboard();
  fireEvent.click(pad());
  expect(play).toHaveBeenCalledTimes(1);
});
it('pins with sticky positioning, persists the choice and installs no window or document scroll listener', () => {
  const windowListen = vi.spyOn(window, 'addEventListener');
  const documentListen = vi.spyOn(document, 'addEventListener');
  const view = keyboard();
  const region = screen.getByRole('region', { name: /Drum pad instrument/ });
  const pin = screen.getByRole('button', { name: 'Pin drum pads to the top of the screen' });
  expect(region).toHaveStyle({ position: 'relative' });
  expect(pin).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(pin);
  expect(pin).toHaveAttribute('aria-pressed', 'true');
  expect(region).toHaveStyle({ position: 'sticky', top: '10px' });
  expect(cookieUtils.getCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED)).toBe('true');
  expect(windowListen.mock.calls.filter(([event]) => event === 'scroll')).toHaveLength(0);
  expect(documentListen.mock.calls.filter(([event]) => event === 'scroll')).toHaveLength(0);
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
});
