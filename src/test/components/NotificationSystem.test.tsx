import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { NotificationSystem, type Notification } from '../../components/common/NotificationSystem';
import { ProcessingButton } from '../../components/common/ProcessingDialog';
import { AppContextProvider, initialState, useAppContext } from '../../context/AppContext';
import * as projectHistory from '../../utils/projectHistory';
import { undoWarning } from '../fixtures/undoLossQuestion';
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
it('dismisses only the named notification through an accessible button', () => {
  function Harness() {
    const [notifications, setNotifications] = useState<Notification[]>([
      { id: 'one', type: 'success', title: 'Saved preset', message: 'First notification' },
      { id: 'two', type: 'warning', title: 'Another notice', message: 'Second notification' },
    ]);
    return (
      <NotificationSystem
        notifications={notifications}
        onDismiss={(id) => setNotifications((items) => items.filter((item) => item.id !== id))}
      />
    );
  }
  render(<Harness />);
  expect(screen.getByRole('region', { name: 'Notifications' })).toHaveAttribute(
    'aria-live',
    'polite',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss Saved preset notification' }));
  expect(screen.queryByText('First notification')).not.toBeInTheDocument();
  expect(screen.getByText('Second notification')).toBeVisible();
});
it('auto-dismisses at the specified duration and cleans timers on unmount', () => {
  vi.useFakeTimers();
  const dismiss = vi.fn();
  const { unmount } = render(
    <NotificationSystem
      notifications={[
        { id: 'one', type: 'info', title: 'Info', message: 'Message', duration: 1000 },
      ]}
      onDismiss={dismiss}
    />,
  );
  act(() => vi.advanceTimersByTime(999));
  expect(dismiss).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(dismiss).toHaveBeenCalledWith('one');
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('is already there, empty, when the first message comes: one, after its dialog has gone', async () => {
  vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
  let context!: ReturnType<typeof useAppContext>;
  function Page() {
    context = useAppContext();
    return (
      <>
        <ProcessingButton instrument="drum" focusedIndex={0} />
        <NotificationSystem notifications={context.state.notifications} onDismiss={() => {}} />
      </>
    );
  }
  render(
    <AppContextProvider>
      <Page />
    </AppContextProvider>,
  );
  const region = screen.getByRole('region', { name: 'Notifications' });
  expect(region).toHaveAttribute('aria-live', 'polite');
  expect(region.querySelectorAll('[data-notification-type]')).toHaveLength(0);
  expect(region.querySelector('button')).toBeNull();
  // Without content it has no size, so it cannot cover anything.
  expect(region.style.padding + region.style.width + region.style.height).toBe('');

  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 64, sampleRate: 44100 });
  audioBuffer.getChannelData(0).fill(0.5, 8, 60);
  act(() =>
    context.dispatch({
      type: 'UPDATE_DRUM_SAMPLE',
      payload: {
        index: 0,
        updates: { ...initialState.drumSamples[0], audioBuffer, isLoaded: true, name: 'kick.wav' },
      },
    }),
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Processing' }));
  await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
  await waitFor(() => expect(undoWarning()).toBeVisible());

  const heard: { text: string; dialogGone: boolean }[] = [];
  const observer = new MutationObserver((changes) => {
    for (const { addedNodes } of changes)
      for (const node of addedNodes)
        heard.push({
          text: node.textContent ?? '',
          dialogGone: !document.querySelector('[role="dialog"]'),
        });
  });
  observer.observe(region, { childList: true });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(heard).toHaveLength(1));
  observer.disconnect();
  expect(heard[0].text).toContain('cleanup stopped');
  expect(heard[0].text).toContain('Your samples were not changed.');
  expect(heard[0].dialogGone).toBe(true);
  expect(screen.getByRole('region', { name: 'Notifications' })).toBe(region);
});
