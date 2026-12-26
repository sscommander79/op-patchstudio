import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisterSWOptions } from 'vite-plugin-pwa/types';
import { PWAUpdatePrompt } from '../../components/common/PWAUpdatePrompt';
import { DrumTool } from '../../components/drum/DrumTool';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  type AppAction,
} from '../../context/AppContext';

const pwa = vi.hoisted(() => ({
  options: undefined as RegisterSWOptions | undefined,
  deferRegistration: false,
  update: vi.fn(async () => undefined),
  postMessage: vi.fn(),
  registration: {} as { waiting: { postMessage: (message: unknown) => void } | null },
}));

vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: RegisterSWOptions) => {
    pwa.options = options;
    if (!pwa.deferRegistration)
      options.onRegisteredSW?.('/sw.js', pwa.registration as unknown as ServiceWorkerRegistration);
    return pwa.update;
  },
}));

/** Loads two drum sounds, so that the windows of the real kit have something to work on. */
function LoadSounds() {
  const { dispatch } = useAppContext();
  const load = () => {
    const audioBuffer = new AudioContext().createBuffer(1, 8_000, 8_000);
    dispatch({
      type: 'RESTORE_SESSION',
      payload: {
        ...initialState,
        drumSamples: ['kick.wav', 'snare.wav'].map((name, index) => ({
          ...initialState.drumSamples[0],
          file: new File([name], name),
          audioBuffer,
          name,
          isLoaded: true,
          outPoint: 1,
          duration: 1,
          isAssigned: true,
          assignedKey: index,
          originalIndex: index,
        })),
      } as unknown as Extract<AppAction, { type: 'RESTORE_SESSION' }>['payload'],
    });
  };
  return <button onClick={load}>load sounds</button>;
}

describe('PWAUpdatePrompt', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: new EventTarget(),
    });
    pwa.options = undefined;
    pwa.deferRegistration = false;
    pwa.registration = { waiting: { postMessage: pwa.postMessage } };
    pwa.update.mockClear();
    pwa.postMessage.mockClear();
  });

  it('waits for explicit user action before activating an available update', async () => {
    const reloadPage = vi.fn();
    render(<PWAUpdatePrompt reloadPage={reloadPage} />);

    act(() => pwa.options?.onNeedRefresh?.());
    expect(screen.getByRole('status')).toHaveTextContent('An update is ready');
    expect(pwa.postMessage).toHaveBeenCalledWith({ type: 'OPSTUDIO_CLAIM_WAITING' });

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Update now' })));
    expect(pwa.postMessage).toHaveBeenCalledWith({ type: 'OPSTUDIO_ACTIVATE_IF_SOLE_CLIENT' });
    act(() => pwa.options?.onNeedReload?.());
    expect(reloadPage).toHaveBeenCalledOnce();
  });

  it('claims a waiting worker when registration resolves after the refresh event', () => {
    pwa.deferRegistration = true;
    render(<PWAUpdatePrompt />);
    act(() => pwa.options?.onNeedRefresh?.());
    expect(pwa.postMessage).not.toHaveBeenCalled();
    act(() =>
      pwa.options?.onRegisteredSW?.('/sw.js', {
        waiting: { postMessage: pwa.postMessage },
      } as unknown as ServiceWorkerRegistration),
    );
    expect(pwa.postMessage).toHaveBeenCalledWith({ type: 'OPSTUDIO_CLAIM_WAITING' });
  });

  it('allows the update prompt to be deferred without changing the current session', () => {
    const reloadPage = vi.fn();
    render(<PWAUpdatePrompt reloadPage={reloadPage} />);
    act(() => pwa.options?.onNeedRefresh?.());

    fireEvent.click(screen.getByRole('button', { name: 'Later' }));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(pwa.postMessage).toHaveBeenCalledTimes(1);
    expect(pwa.postMessage).toHaveBeenCalledWith({ type: 'OPSTUDIO_CLAIM_WAITING' });
    act(() => pwa.options?.onNeedReload?.());
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('shows nothing when the files are stored: a notice nobody asked for can swallow a click', () => {
    const reloadPage = vi.fn();
    const { container } = render(<PWAUpdatePrompt reloadPage={reloadPage} />);
    act(() => pwa.options?.onOfflineReady?.());

    expect(container).toBeEmptyDOMElement();
    expect(pwa.postMessage).not.toHaveBeenCalled();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('keeps Later as the deferral for a blocked update', async () => {
    render(<PWAUpdatePrompt />);
    act(() => pwa.options?.onNeedRefresh?.());
    act(() =>
      navigator.serviceWorker.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'OPSTUDIO_UPDATE_BLOCKED_OPEN_TABS' },
        }),
      ),
    );

    expect(screen.getByRole('button', { name: 'Update now' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Got it' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not reload this tab when another tab activates an update', () => {
    const reloadPage = vi.fn();
    render(<PWAUpdatePrompt reloadPage={reloadPage} />);
    act(() => pwa.options?.onNeedRefresh?.());

    act(() => pwa.options?.onNeedReload?.());

    expect(reloadPage).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('An update is ready');
  });

  it('keeps the worker waiting when another studio tab is open and allows a retry', async () => {
    const reloadPage = vi.fn();
    render(<PWAUpdatePrompt reloadPage={reloadPage} />);
    act(() => pwa.options?.onNeedRefresh?.());
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Update now' })));

    act(() =>
      navigator.serviceWorker.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'OPSTUDIO_UPDATE_BLOCKED_OPEN_TABS' },
        }),
      ),
    );

    expect(screen.getByRole('status')).toHaveTextContent('Close other OP-PatchStudio tabs');
    act(() => pwa.options?.onNeedReload?.());
    expect(reloadPage).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Update now' })));
    expect(
      pwa.postMessage.mock.calls.filter(
        ([message]) => message.type === 'OPSTUDIO_ACTIVATE_IF_SOLE_CLIENT',
      ),
    ).toHaveLength(2);
  });

  const updateNow = () => fireEvent.click(screen.getByRole('button', { name: 'Update now' }));
  /** The new version has taken over: it waits no longer, and the page is told to reload. */
  const takesOver = () => {
    pwa.registration.waiting = null;
    act(() => pwa.options?.onNeedReload?.());
  };

  it('does not reload for an Update now that Later took back', () => {
    const reloadPage = vi.fn();
    render(<PWAUpdatePrompt reloadPage={reloadPage} />);
    act(() => pwa.options?.onNeedRefresh?.());
    updateNow();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    takesOver();
    expect(reloadPage).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not reload once it is gone from the page', () => {
    const reloadPage = vi.fn();
    const { unmount } = render(<PWAUpdatePrompt reloadPage={reloadPage} />);
    act(() => pwa.options?.onNeedRefresh?.());
    updateNow();
    unmount();
    takesOver();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('does not bring the notice back when the other tabs are told of after Later', () => {
    render(<PWAUpdatePrompt />);
    const blocked = () =>
      act(() =>
        navigator.serviceWorker.dispatchEvent(
          new MessageEvent('message', { data: { type: 'OPSTUDIO_UPDATE_BLOCKED_OPEN_TABS' } }),
        ),
      );
    act(() => pwa.options?.onNeedRefresh?.());
    updateNow();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    blocked();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // The next update is a new question.
    act(() => pwa.options?.onNeedRefresh?.());
    updateNow();
    blocked();
    expect(screen.getByRole('status')).toHaveTextContent('Close other OP-PatchStudio tabs');
  });

  it.each([
    ['Trim', 'Trim', 'Playback start seconds', '0.25', 'Cancel'],
    ['Bulk edit', 'Edit multiple sounds', 'Play mode', 'loop', 'Cancel'],
  ])('waits for %s with a change that is not saved', (_window, opens, field, value, closes) => {
    const reloadPage = vi.fn();
    render(
      <AppContextProvider>
        <LoadSounds />
        <DrumTool />
        <PWAUpdatePrompt reloadPage={reloadPage} />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'load sounds' }));
    act(() => pwa.options?.onNeedRefresh?.());
    updateNow();
    fireEvent.click(screen.getByRole('button', { name: opens }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(field), { target: { value } });
    takesOver();
    expect(reloadPage).not.toHaveBeenCalled();
    // Not at a later press either, as long as the window is open.
    updateNow();
    expect(reloadPage).not.toHaveBeenCalled();
    expect(String((dialog.getByLabelText(field) as HTMLInputElement).value)).toBe(value);
    fireEvent.click(dialog.getByRole('button', { name: closes }));
    updateNow();
    expect(reloadPage).toHaveBeenCalledOnce();
  });

  it.each([
    ['a recorder', { 'data-recording-modal': 'true' }],
    ['a window with work in it', { 'data-workspace-modal': 'import' }],
  ])('waits for %s, and reloads on the next Update now', (_what, marker) => {
    const reloadPage = vi.fn();
    const page = (open: boolean) => (
      <>
        {open && <div role="dialog" aria-modal="true" {...marker} />}
        <PWAUpdatePrompt reloadPage={reloadPage} />
      </>
    );
    const { rerender } = render(page(false));
    act(() => pwa.options?.onNeedRefresh?.());
    updateNow();
    rerender(page(true));
    takesOver();
    expect(reloadPage).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('An update is ready');
    rerender(page(false));
    // Closing the window is no yes to losing what is not saved.
    expect(reloadPage).not.toHaveBeenCalled();
    updateNow();
    expect(reloadPage).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).not.toHaveTextContent('Close other OP-PatchStudio tabs');
  });

  describe('while something is pressed', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const pass = (time: number) => act(() => vi.advanceTimersByTime(time));

    it('waits until the press and its click are over', () => {
      render(<PWAUpdatePrompt />);
      fireEvent.pointerDown(document.body);
      act(() => pwa.options?.onNeedRefresh?.());
      pass(5_000);
      expect(screen.queryByRole('status')).toBeNull();
      // The worker is claimed all the same.
      expect(pwa.postMessage).toHaveBeenCalledWith({ type: 'OPSTUDIO_CLAIM_WAITING' });
      fireEvent.pointerUp(document.body);
      expect(screen.queryByRole('status')).toBeNull();
      pass(1_000);
      expect(screen.getByRole('status')).toHaveTextContent('An update is ready');
    });

    it('waits for the next press as well, when that follows at once', () => {
      render(<PWAUpdatePrompt />);
      fireEvent.pointerDown(document.body);
      act(() => pwa.options?.onNeedRefresh?.());
      fireEvent.pointerUp(document.body);
      pass(100);
      fireEvent.pointerDown(document.body);
      pass(5_000);
      expect(screen.queryByRole('status')).toBeNull();
      fireEvent.pointerCancel(document.body);
      pass(1_000);
      expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('stays when it is there already, so that its own buttons can be pressed', () => {
      render(<PWAUpdatePrompt />);
      act(() => pwa.options?.onNeedRefresh?.());
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Later' }));
      expect(screen.getByRole('status')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Later' }));
      expect(screen.queryByRole('status')).toBeNull();
    });

    /** With the number of the finger, which jsdom does not know. */
    const finger = (type: string, pointerId: number) =>
      fireEvent(document.body, Object.assign(new Event(type, { bubbles: true }), { pointerId }));

    it.each(['pointerup', 'pointercancel'])('waits for the last finger, at %s', (end) => {
      render(<PWAUpdatePrompt />);
      finger('pointerdown', 1);
      finger('pointerdown', 2);
      act(() => pwa.options?.onNeedRefresh?.());
      finger(end, 1);
      pass(5_000);
      expect(screen.queryByRole('status')).toBeNull();
      finger(end, 2);
      pass(1_000);
      expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('waits no longer for a press whose release went to another window', () => {
      render(<PWAUpdatePrompt />);
      finger('pointerdown', 1);
      act(() => pwa.options?.onNeedRefresh?.());
      fireEvent.blur(window);
      pass(1_000);
      expect(screen.getByRole('status')).toBeInTheDocument();
    });
  });
});
