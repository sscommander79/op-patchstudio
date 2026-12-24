import { StrictMode } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecorderReservation, recordingLeases } from '../../audio/recording/recordingLease';
import { RecordingModal } from '../../components/common/RecordingModal';
import { AppContextProvider } from '../../context/AppContext';
import { audioContextManager } from '../../utils/audioContext';

// The recorder with its real session. Only what the browser does is made up.
vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({ default: '/test.js' }));

const tracks: Array<EventTarget & { readyState: string }> = [];
/** What the recorder asked of its processor. */
const posted: string[] = [];
/** What an input waits for before it is open, and when it is closed. */
let holdOpen: Promise<void> | undefined, holdClose: Promise<void> | undefined;
function gate() {
  let open!: () => void;
  const closed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { closed, open };
}
const live = () => tracks.filter(({ readyState }) => readyState === 'live'),
  button = (name: string) => screen.getByRole('button', { name }),
  alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent),
  state = () => document.querySelector<HTMLElement>('[data-capture-state]')?.dataset.captureState,
  isOn = () => waitFor(() => expect(state()).toBe('monitoring')),
  /** Lets everything happen that waits for nothing. */
  settle = () => act(() => new Promise<void>((resolve) => void setTimeout(resolve, 30)));

beforeEach(() => {
  tracks.length = posted.length = 0;
  holdOpen = holdClose = undefined;
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.assign(navigator.mediaDevices, {
    getUserMedia: vi.fn(async () => {
      const track = Object.assign(new EventTarget(), {
        readyState: 'live',
        getSettings: () => ({ sampleRate: 48_000, channelCount: 1 }),
        stop: () => {
          track.readyState = 'ended';
        },
      });
      tracks.push(track);
      return { getAudioTracks: () => [track], getTracks: () => [track] };
    }),
    enumerateDevices: vi.fn(async () => []),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal(
    'AudioWorkletNode',
    class extends EventTarget {
      port = {
        onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
        postMessage: ({ type }: { type: string }) => {
          posted.push(type);
          if (type === 'stop')
            queueMicrotask(() => this.port.onmessage?.({ data: { type: 'stopped' } }));
        },
        close: () => undefined,
      };
      connect() {}
      disconnect() {}
    },
  );
  vi.spyOn(audioContextManager, 'createContext').mockImplementation(
    () =>
      Object.assign(new EventTarget(), {
        sampleRate: 48_000,
        state: 'running',
        destination: {},
        audioWorklet: { addModule: async () => undefined },
        createMediaStreamSource: () => ({ connect: () => undefined, disconnect: () => undefined }),
        suspend: async () => undefined,
        resume: () => holdOpen ?? Promise.resolve(),
        close: () => holdClose ?? Promise.resolve(),
      }) as unknown as AudioContext,
  );
});
afterEach(async () => {
  cleanup();
  await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function open() {
  render(
    <StrictMode>
      <AppContextProvider>
        <RecordingModal
          isOpen
          onClose={() => undefined}
          instrument="multisample"
          target={{ kind: 'multisample' }}
        />
      </AppContextProvider>
    </StrictMode>,
  );
  return userEvent.setup();
}

describe('an input that is asked for again while the one before it still closes', () => {
  it.each(['Enable input', 'Start recording'])(
    'is opened once, for the last request: %s',
    async (last) => {
      const user = open();
      await user.click(button('Enable input'));
      await isOn();
      const closing = gate();
      holdClose = closing.closed;
      // This lets go of the input that is open, and waits until it is closed.
      await user.click(button('Enable input'));
      await user.click(button(last));
      await settle();
      closing.open();
      holdClose = undefined;
      await settle();
      expect(live()).toHaveLength(1);
      expect(state()).toBe(last === 'Start recording' ? 'recording' : 'monitoring');
      expect(alerts()).toEqual([]);
      await user.click(button('Stop recording'));
      await waitFor(() => expect(live()).toEqual([]));
      // Nothing is left of the requests that were replaced, so another recorder can begin.
      await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
      new RecorderReservation('tracks').use()();
    },
  );
});

describe('an input that fails while the one before it still closes', () => {
  it('stays failed, with its reason, when that is closed', async () => {
    const user = open();
    await user.click(button('Enable input'));
    await isOn();
    const closing = gate();
    holdClose = closing.closed;
    await user.click(button('Enable input'));
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(
      new DOMException('No', 'NotFoundError'),
    );
    await user.click(button('Enable input'));
    await waitFor(() => expect(state()).toBe('error'));
    expect(alerts()).toEqual([expect.stringMatching(/No audio input was found/)]);
    closing.open();
    await settle();
    expect(state()).toBe('error');
    expect(alerts()).toEqual([expect.stringMatching(/No audio input was found/)]);
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  });
});

describe('stopping while the input opens', () => {
  it.each(['Start recording', 'Wait for sound'])(
    'ends “%s” as well, without an error',
    async (name) => {
      const user = open();
      if (name === 'Wait for sound')
        await user.selectOptions(screen.getByLabelText('Recording starts'), 'sound');
      holdOpen = gate().closed;
      await user.click(button(name));
      await waitFor(() => expect(live()).toHaveLength(1));
      await user.click(button('Stop recording'));
      await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
      await settle();
      expect(alerts()).toEqual([]);
      expect(live()).toEqual([]);
      expect(posted).not.toContain(name === 'Wait for sound' ? 'arm' : 'start');
      // It can be started again.
      holdOpen = undefined;
      await user.click(button(name));
      await waitFor(() => expect(state()).toBe(name === 'Wait for sound' ? 'armed' : 'recording'));
      await user.click(button('Stop recording'));
    },
  );

  it('ends it also when only the list of inputs is still missing', async () => {
    const user = open(),
      list = gate();
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockImplementation(async () => {
      await list.closed;
      return [];
    });
    await user.click(button('Start recording'));
    await isOn();
    await user.click(button('Stop recording'));
    list.open();
    await settle();
    expect(alerts()).toEqual([]);
    expect(posted).not.toContain('start');
    expect(live()).toEqual([]);
  });
});
