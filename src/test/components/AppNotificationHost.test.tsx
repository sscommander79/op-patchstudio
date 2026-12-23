import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../../App';
import { useAppContext } from '../../context/AppContext';

// Only the mount point of the notification host is under test.
vi.mock('../../components/common/StudioShell', () => ({
  StudioShell: function Workspace() {
    const { dispatch } = useAppContext();
    return (
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: 'ADD_NOTIFICATION',
            payload: { id: 'left', type: 'info', title: 'Download canceled', message: 'Left' },
          })
        }
      >
        Notify
      </button>
    );
  },
}));
vi.mock('../../hooks/useSessionManagement', () => ({
  useSessionManagement: () => ({ saveSession: vi.fn(), recoveryPending: false }),
}));
vi.mock('../../components/common/FeedbackPage', () => ({
  FeedbackPage: () => <h1>Feedback</h1>,
}));
vi.mock('../../components/common/DonatePage', () => ({ DonatePage: () => <h1>Support</h1> }));
vi.mock('../../components/common/AudioImportProvider', () => ({
  AudioImportProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../../components/common/Footer', () => ({ Footer: () => null }));
vi.mock('../../components/common/PWAInstallPrompt', () => ({ default: () => null }));
vi.mock('../../components/common/PWAUpdatePrompt', () => ({ PWAUpdatePrompt: () => null }));
vi.mock('../../components/common/BuildIdentityNotice', () => ({
  BuildIdentityNotice: () => null,
}));
vi.mock('../../components/common/ProjectKeyboardShortcuts', () => ({
  ProjectKeyboardShortcuts: () => null,
}));
vi.mock('../../components/common/SessionRestorationModal', () => ({
  SessionRestorationModal: () => null,
}));

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

it.each([
  ['#/feedback', 'Feedback'],
  ['#/donate', 'Support'],
])('keeps the same notification on screen after moving to %s', async (hash, heading) => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Notify' }));
  const shown = screen.getByText('Left');
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  expect(screen.getByText('Left')).toBe(shown);
});

it.each([
  ['', 'Notify'],
  ['#/feedback', 'Feedback'],
  ['#/donate', 'Support'],
])('has one empty notification region on "%s" before the first message', async (hash, loaded) => {
  window.location.hash = hash;
  render(<App />);
  expect(await screen.findByText(loaded)).toBeInTheDocument();
  const region = screen.getByRole('region', { name: 'Notifications' });
  expect(screen.getAllByRole('region', { name: 'Notifications' })).toHaveLength(1);
  expect(region).toHaveAttribute('aria-live', 'polite');
  expect(region.querySelector('[data-notification-type], button')).toBeNull();
});

it('keeps one region, the same node, across every route', async () => {
  render(<App />);
  const region = screen.getByRole('region', { name: 'Notifications' });
  for (const [hash, loaded] of [
    ['#/feedback', 'Feedback'],
    ['#/donate', 'Support'],
    ['#/studio/library', 'Notify'],
  ]) {
    await act(async () => {
      window.location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByText(loaded)).toBeInTheDocument();
    expect(screen.getAllByRole('region', { name: 'Notifications' })).toEqual([region]);
  }
});
