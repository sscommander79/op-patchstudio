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
