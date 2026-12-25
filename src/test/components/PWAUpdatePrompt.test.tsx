import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisterSWOptions } from 'vite-plugin-pwa/types';
import { PWAUpdatePrompt } from '../../components/common/PWAUpdatePrompt';

const pwa = vi.hoisted(() => ({
  options: undefined as RegisterSWOptions | undefined,
  deferRegistration: false,
  update: vi.fn(async () => undefined),
  postMessage: vi.fn(),
}));

vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: RegisterSWOptions) => {
    pwa.options = options;
    if (!pwa.deferRegistration)
      options.onRegisteredSW?.('/sw.js', {
        waiting: { postMessage: pwa.postMessage },
      } as unknown as ServiceWorkerRegistration);
    return pwa.update;
  },
}));

describe('PWAUpdatePrompt', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: new EventTarget(),
    });
    pwa.options = undefined;
    pwa.deferRegistration = false;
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
  });
});
