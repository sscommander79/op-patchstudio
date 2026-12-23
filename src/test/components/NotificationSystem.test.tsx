import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NotificationSystem, type Notification } from '../../components/common/NotificationSystem';
afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

const info = (id: string, extra: Partial<Notification> = {}): Notification => ({
  id,
  type: 'info',
  title: `Title ${id}`,
  message: `Message ${id}`,
  duration: 1000,
  ...extra,
});

/** Fake timers, and a new dismiss callback on every render, as the app passes one. */
function timed(initial: Notification[]) {
  vi.useFakeTimers();
  const dismissed: string[] = [];
  const view = (notifications: Notification[]) => (
    <NotificationSystem notifications={notifications} onDismiss={(id) => dismissed.push(id)} />
  );
  const rendered = render(view(initial));
  return {
    dismissed,
    show: (notifications: Notification[]) => rendered.rerender(view(notifications)),
    wait: (milliseconds: number) => act(() => vi.advanceTimersByTime(milliseconds)),
    unmount: rendered.unmount,
  };
}

it('does not renew an expiry for an unrelated render or a new dismiss callback', () => {
  const one = info('one');
  const host = timed([one]);
  host.wait(600);
  host.show([one]);
  host.wait(400);
  expect(host.dismissed).toEqual(['one']);
});

it('does not renew an expiry when another notification is added or removed', () => {
  const one = info('one');
  const two = info('two');
  const host = timed([one]);
  host.wait(600);
  host.show([one, two]);
  host.wait(200);
  host.show([one, two, info('three')]);
  host.wait(200);
  expect(host.dismissed).toEqual(['one']);
  host.show([two]);
  host.wait(600);
  expect(host.dismissed).toEqual(['one', 'two']);
});

it('renews only the expiry of a replaced notification', () => {
  const one = info('one');
  const queued = info('queue', { message: 'First' });
  const host = timed([one, queued]);
  host.wait(600);
  host.show([one, info('queue', { message: 'Second' })]);
  host.wait(400);
  expect(host.dismissed).toEqual(['one']);
  host.wait(599);
  expect(host.dismissed).toEqual(['one']);
  host.wait(1);
  expect(host.dismissed).toEqual(['one', 'queue']);
});

it('drops the timer of a notification removed by hand and leaves no timer behind', () => {
  const two = info('two');
  const lasting: Notification = { id: 'e', type: 'error', title: 'Failed', message: 'Lasting' };
  const host = timed([info('one'), two, lasting]);
  host.show([two, lasting]);
  expect(vi.getTimerCount()).toBe(1);
  host.wait(60_000);
  expect(host.dismissed).toEqual(['two']);
  host.show([info('four'), lasting]);
  host.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a pinned card outside the scrolling stack, first and without its own announcement', () => {
  const host = timed([
    info('old'),
    { id: 'e', type: 'error', title: 'Failed', message: 'Lasting' },
    info('queue', { pinned: true, silent: true }),
  ]);
  const region = screen.getByRole('region', { name: 'Notifications' });
  const card = (message: string) =>
    screen.getByText(message).closest<HTMLElement>('[data-notification-type]')!;
  const stack = card('Message old').parentElement!;
  expect(stack).toHaveAttribute('data-notification-stack');
  expect(stack.style.overflowY).toBe('auto');
  expect(card('Lasting').parentElement).toBe(stack);
  expect(stack).not.toContainElement(card('Message queue'));
  expect(card('Message queue')).toHaveAttribute('aria-live', 'off');
  expect(region.querySelector('[data-notification-type]')).toBe(card('Message queue'));
  expect(region.style.maxHeight).not.toBe('');
  expect(region).toHaveAttribute('aria-live', 'polite');
  host.unmount();
});

it('never expires a pinned card by default, unlike the other notices', () => {
  const host = timed([
    info('plain', { duration: undefined }),
    info('queue', { duration: undefined, pinned: true }),
  ]);
  host.wait(60_000);
  expect(host.dismissed).toEqual(['plain']);
  host.unmount();
});
