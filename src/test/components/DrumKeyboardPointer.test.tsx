import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext, useProjectHistory } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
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
const initialWidth = window.innerWidth;
beforeEach(() => {
  cookieUtils.setCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED, 'false', 365);
  play.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: initialWidth });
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
  const tree = (hidden = false) => (
    <AppContextProvider>
      <LoadPads />
      <DrumKeyboardContainer
        hidden={hidden}
        isOrganizeMode={false}
        setIsOrganizeMode={vi.fn()}
        onSelectSample={onSelectSample}
      />
    </AppContextProvider>
  );
  const view = render(tree());
  fireEvent.click(screen.getByRole('button', { name: 'Load test pads' }));
  return { ...view, setHidden: (hidden: boolean) => view.rerender(tree(hidden)) };
}
function pad(name = 'KD1') {
  return screen.getByRole('button', {
    name: new RegExp(`^(?:${name} drum key|Pad [0-9]+, ${name}(?:,|$))`),
  });
}
function pointer(
  element: HTMLElement | Window,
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
  const group = screen.getByRole('group', { name: 'Drum keyboard' });
  expect(group.style.touchAction ?? '').toBe('');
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
it('gives the pin to the project: what was saved comes back, and Undo does not know about it', async () => {
  let saved: ReturnType<typeof serializeProject> | undefined;
  function Project() {
    const { state, dispatch } = useAppContext();
    const { canUndo } = useProjectHistory();
    return (
      <>
        <output data-testid="can-undo">{String(canUndo)}</output>
        <button onClick={() => (saved = serializeProject(state))}>Save</button>
        <button
          onClick={async () =>
            dispatch({
              type: 'RESTORE_SESSION',
              payload: await deserializeProject(saved!.session, async () => null),
            })
          }
        >
          Restore
        </button>
      </>
    );
  }
  render(
    <AppContextProvider>
      <Project />
      <DrumKeyboardContainer isOrganizeMode={false} setIsOrganizeMode={vi.fn()} />
    </AppContextProvider>,
  );
  const pin = screen.getByRole('button', { name: 'Pin drum pads to the top of the screen' });
  fireEvent.click(pin);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  fireEvent.click(pin);
  expect(pin).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByTestId('can-undo')).toHaveTextContent('false');
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  await waitFor(() => expect(pin).toHaveAttribute('aria-pressed', 'true'));
  expect(cookieUtils.getCookie(COOKIE_KEYS.DRUM_KEYBOARD_PINNED)).toBe('true');
  expect(screen.getByTestId('can-undo')).toHaveTextContent('false');
});

function width(value: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value });
  fireEvent(window, new Event('resize'));
}
function tap(key: HTMLElement, pointerId: number) {
  pointer(key, 'pointerdown', 'touch', pointerId);
  pointer(key, 'pointerup', 'touch', pointerId);
  click(key);
}
it('switching banks resets a held pad before its off-pad release', () => {
  width(390);
  keyboard();
  pointer(pad(), 'pointerdown', 'touch', 11);
  fireEvent.click(screen.getByRole('button', { name: 'Upper pads 13–24' }));
  pointer(window, 'pointerup', 'touch', 11);
  fireEvent.click(screen.getByRole('button', { name: 'Lower pads 1–12' }));
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  tap(pad(), 22);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  expect(play).toHaveBeenCalledTimes(2);
});
it('another pointer can release the same pad after a bank switch before the old pointer ends', () => {
  width(390);
  keyboard();
  pointer(pad(), 'pointerdown', 'touch', 11);
  fireEvent.click(screen.getByRole('button', { name: 'Upper pads 13–24' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lower pads 1–12' }));
  fireEvent.click(pad());
  expect(play).toHaveBeenCalledTimes(2);
  tap(pad(), 22);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  expect(play).toHaveBeenCalledTimes(3);
});
it('pen pointerleave followed by pointerup off-pad releases the held pad', () => {
  keyboard();
  const key = pad();
  pointer(key, 'pointerdown', 'pen', 11);
  pointer(key, 'pointerleave', 'pen', 11);
  pointer(window, 'pointerup', 'pen', 11);
  expect(key).toHaveAttribute('aria-pressed', 'false');
  expect(key).not.toHaveAttribute('data-pad-pressed');
  fireEvent.click(key);
  expect(play).toHaveBeenCalledTimes(2);
});
it.each(['pointerup', 'pointercancel'])(
  'window %s releases an off-pad pointer and clears its guard',
  (event) => {
    keyboard();
    const key = pad();
    pointer(key, 'pointerdown', 'touch', 11);
    pointer(window, event, 'touch', 11);
    expect(key).toHaveAttribute('aria-pressed', 'false');
    expect(key).not.toHaveAttribute('data-pad-pressed');
    fireEvent.click(key);
    expect(play).toHaveBeenCalledTimes(2);
    tap(key, 22);
    expect(key).toHaveAttribute('aria-pressed', 'false');
    expect(play).toHaveBeenCalledTimes(3);
  },
);
it('reusing a pointerId on another pad releases its previous key', () => {
  keyboard();
  const first = pad(),
    second = pad('SD1');
  pointer(first, 'pointerdown', 'pen', 11);
  pointer(second, 'pointerdown', 'pen', 11);
  expect(first).toHaveAttribute('aria-pressed', 'false');
  expect(first).not.toHaveAttribute('data-pad-pressed');
  expect(second).toHaveAttribute('aria-pressed', 'true');
  pointer(second, 'pointerup', 'pen', 11);
  click(second);
  expect(second).toHaveAttribute('aria-pressed', 'false');
  expect(play).toHaveBeenCalledTimes(2);
});
it.each([
  [1024, 390],
  [390, 1024],
])('resizing from %s to %s resets held pointers and pending activations', (from, to) => {
  width(from);
  keyboard();
  pointer(pad(), 'pointerdown', 'touch', 11);
  width(to);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(pad());
  expect(play).toHaveBeenCalledTimes(2);
  tap(pad(), 22);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  expect(play).toHaveBeenCalledTimes(3);
});
it('hidden transitions reset held pointers and pending activations', () => {
  const view = keyboard(),
    key = pad();
  pointer(key, 'pointerdown', 'touch', 11);
  view.setHidden(true);
  expect(key).toHaveAttribute('aria-pressed', 'false');
  expect(key).not.toHaveAttribute('data-pad-pressed');
  view.setHidden(false);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(pad());
  expect(play).toHaveBeenCalledTimes(2);
  tap(pad(), 22);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  expect(play).toHaveBeenCalledTimes(3);
});
it('StrictMode installs and removes pointer fallbacks symmetrically', () => {
  const add = vi.spyOn(window, 'addEventListener'),
    remove = vi.spyOn(window, 'removeEventListener');
  const view = render(
    <StrictMode>
      <AppContextProvider>
        <DrumKeyboardContainer isOrganizeMode={false} setIsOrganizeMode={vi.fn()} />
      </AppContextProvider>
    </StrictMode>,
  );
  const active = (type: string) => {
    const counts = new Map<unknown, number>();
    for (const [event, listener] of add.mock.calls)
      if (event === type) counts.set(listener, (counts.get(listener) ?? 0) + 1);
    for (const [event, listener] of remove.mock.calls)
      if (event === type) counts.set(listener, (counts.get(listener) ?? 0) - 1);
    return [...counts.values()].reduce((total, count) => total + count, 0);
  };
  for (const event of ['pointerup', 'pointercancel', 'blur']) expect(active(event)).toBe(1);
  pointer(pad(), 'pointerdown', 'pen', 11);
  pointer(window, 'pointerup', 'pen', 11);
  expect(pad()).toHaveAttribute('aria-pressed', 'false');
  view.unmount();
  for (const event of ['pointerup', 'pointercancel', 'blur']) expect(active(event)).toBe(0);
});
