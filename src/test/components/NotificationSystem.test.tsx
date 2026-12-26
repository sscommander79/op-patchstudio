import { useRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { NotificationSystem, type Notification } from '../../components/common/NotificationSystem';
import { useOwnedDialog } from '../../hooks/useOwnedDialog';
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

it('puts the newest pinned card first and brings it into view', () => {
  const older = info('older', { pinned: true });
  const host = timed([older]);
  const slot = screen
    .getByText('Message older')
    .closest('[data-notification-type]')!.parentElement!;
  let scrolled = 40;
  Object.defineProperty(slot, 'scrollTop', {
    configurable: true,
    get: () => scrolled,
    set: (value: number) => (scrolled = value),
  });
  host.show([older, info('newer', { pinned: true })]);
  expect(Array.from(slot.children, (card) => card.textContent)).toEqual([
    expect.stringContaining('Message newer'),
    expect.stringContaining('Message older'),
  ]);
  expect(scrolled).toBe(0);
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
  observer.observe(region, { childList: true, subtree: true });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(heard).toHaveLength(1));
  observer.disconnect();
  expect(heard[0].text).toContain('cleanup stopped');
  expect(heard[0].text).toContain('Your samples were not changed.');
  expect(heard[0].dialogGone).toBe(true);
  expect(screen.getByRole('region', { name: 'Notifications' })).toBe(region);
});

function OpenWindow() {
  const dialogRef = useRef<HTMLDivElement>(null);
  useOwnedDialog({ active: true, dialogRef, onClose: () => {} });
  return <div role="dialog" aria-modal="true" ref={dialogRef} tabIndex={-1} />;
}
function openWindow() {
  const { unmount } = render(<OpenWindow />);
  return { remove: unmount };
}
const settled = () => act(async () => vi.advanceTimersByTimeAsync(0));

it('waits while a window is open, and then has its full time', async () => {
  const window = openWindow(),
    { dismissed } = timed([info('late')]);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(dismissed).toEqual([]);
  // Announced at once all the same: it is in the live region, and not hidden from it.
  expect(screen.getByRole('region', { name: 'Notifications' })).toHaveTextContent('Message late');
  window.remove();
  await settled();
  await act(async () => vi.advanceTimersByTimeAsync(999));
  expect(dismissed).toEqual([]);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(dismissed).toEqual(['late']);
});

it('looks at nothing while the page changes and no window comes or goes', async () => {
  const query = vi.spyOn(document, 'querySelectorAll'),
    { dismissed } = timed([info('calm'), info('failed', { type: 'error', duration: undefined })]);
  query.mockClear();
  for (let change = 0; change < 20; change++) {
    document.body.append(document.createElement('p'));
    await settled();
  }
  expect(query).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(dismissed).toEqual(['calm']);
  document.querySelectorAll('body > p').forEach((added) => added.remove());
});

it('has its full time again when a window covered it before it was read', async () => {
  const { dismissed } = timed([info('early')]);
  await act(async () => vi.advanceTimersByTimeAsync(900));
  const window = openWindow();
  await settled();
  await act(async () => vi.advanceTimersByTimeAsync(5_000));
  expect(dismissed).toEqual([]);
  window.remove();
  await settled();
  await act(async () => vi.advanceTimersByTimeAsync(999));
  expect(dismissed).toEqual([]);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(dismissed).toEqual(['early']);
});

it('never loses an error or a pinned notice that came while a window was open', async () => {
  const window = openWindow(),
    { dismissed } = timed([
      info('failed', { type: 'error', duration: undefined }),
      info('kept', { pinned: true, duration: undefined }),
    ]);
  await settled();
  window.remove();
  await settled();
  await act(async () => vi.advanceTimersByTimeAsync(600_000));
  expect(dismissed).toEqual([]);
  expect(screen.getByText('Message failed')).toBeInTheDocument();
  expect(screen.getByText('Message kept')).toBeInTheDocument();
});
