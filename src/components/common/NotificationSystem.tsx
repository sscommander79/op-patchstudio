import { useEffect, useLayoutEffect, useRef } from 'react';
import { hasBlockingModal } from '../../utils/keyboardOwnership';

export type NotificationType = 'success' | 'error' | 'info' | 'warning';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  // In milliseconds. Defaults to 5000; errors and pinned cards have no default and stay until
  // dismissed or removed by whoever added them.
  duration?: number;
  /** Shown above the scrolling stack, so it is always inside the viewport. */
  pinned?: boolean;
  /** Another live region already announces this text, so the card does not. */
  silent?: boolean;
}

interface NotificationSystemProps {
  notifications: Notification[];
  onDismiss: (id: string) => void;
}

/**
 * Padding pulled back by the margin keeps the clip edge outside the cards, so their
 * shadows survive and a fractional height is not shaved off.
 */
const scrollBox = {
  overflowX: 'hidden',
  overflowY: 'auto',
  padding: '4px',
  margin: '-4px',
} as const;

export function NotificationSystem({ notifications, onDismiss }: NotificationSystemProps) {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  // One timer for each notification object: a replacement starts its own expiry, and
  // nothing else (another notification, a render, a new callback) restarts one.
  const timers = useRef(new Map<Notification, number>());
  const region = useRef<HTMLDivElement>(null);

  // Auto-dismiss notifications after their duration. An error without an explicit duration
  // gets no timer, so it cannot disappear before it has been read; nor does a pinned card,
  // which stays for as long as what it says is true.
  // While a window is open the cards wait: they are not seen, so no time runs. They are
  // announced all the same, and have their full time once the window is closed.
  useEffect(() => {
    const running = timers.current;
    const stop = (timer: number, notification: Notification) => {
      window.clearTimeout(timer);
      running.delete(notification);
    };
    const shown = new Set(notifications);
    running.forEach((timer, notification) => {
      if (!shown.has(notification)) stop(timer, notification);
    });
    if (!notifications.length) return;
    const keepTime = () => {
      const wait = hasBlockingModal();
      region.current?.setAttribute('data-notices-wait', String(wait));
      if (wait) {
        running.forEach(stop);
        return;
      }
      notifications.forEach((notification) => {
        const lasting = notification.type === 'error' || notification.pinned;
        const duration = notification.duration || (lasting ? 0 : 5000);
        if (!duration || running.has(notification)) return;
        running.set(
          notification,
          window.setTimeout(() => dismiss.current(notification.id), duration),
        );
      });
    };
    keepTime();
    const windows = new MutationObserver(keepTime);
    windows.observe(document.body, { childList: true, subtree: true });
    return () => windows.disconnect();
  }, [notifications]);

  useEffect(() => {
    const running = timers.current;
    return () => {
      running.forEach((timer) => window.clearTimeout(timer));
      running.clear();
    };
  }, []);

  const getIcon = (type: NotificationType) => {
    switch (type) {
      case 'success':
        return 'fa-check-circle';
      case 'error':
        return 'fa-exclamation-circle';
      case 'warning':
        return 'fa-exclamation-triangle';
      case 'info':
        return 'fa-info-circle';
      default:
        return 'fa-info-circle';
    }
  };

  // Newest first: an older, long card must not push a new one out of sight.
  const pinned = notifications.filter((notification) => notification.pinned).reverse();
  const stacked = notifications.filter((notification) => !notification.pinned);
  const pinnedSlot = useRef<HTMLDivElement>(null);
  const newestPinned = pinned[0]?.id;
  useLayoutEffect(() => {
    if (pinnedSlot.current) pinnedSlot.current.scrollTop = 0;
  }, [newestPinned]);

  const renderCard = (notification: Notification) => {
    const icon = getIcon(notification.type);
    const isError = notification.type === 'error';

    return (
      <div
        key={notification.id}
        // The region announces politely; an error interrupts because it needs a response.
        aria-live={notification.silent ? 'off' : isError ? 'assertive' : undefined}
        aria-atomic="true"
        data-notification-type={notification.type}
        style={{
          backgroundColor: 'var(--color-bg-notification)',
          border: '1px solid var(--color-border-notification)',
          borderRadius: '6px',
          padding: '12px 16px',
          boxShadow: '0 4px 12px var(--color-shadow-elevated)',
          color: 'var(--color-text-secondary)',
          position: 'relative',
          animation: 'slideInRight 0.3s ease-out',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          <i
            aria-hidden="true"
            className={`fas ${icon}`}
            style={{
              color: 'var(--color-text-secondary)',
              fontSize: '16px',
              marginTop: '2px',
              flexShrink: 0,
            }}
          />
          <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <div
              style={{
                fontWeight: '600',
                fontSize: '14px',
                marginBottom: '4px',
                color: 'var(--color-text-primary)',
              }}
            >
              {(isError || notification.type === 'warning') && (
                <span className="studio-visually-hidden">{isError ? 'Error: ' : 'Warning: '}</span>
              )}
              {notification.title}
            </div>
            <div
              style={{
                fontSize: '13px',
                lineHeight: '1.4',
                color: 'var(--color-text-secondary)',
              }}
            >
              {notification.message}
            </div>
          </div>
          <button
            type="button"
            aria-label={`Dismiss ${notification.title} notification`}
            title="Dismiss"
            onClick={() => onDismiss(notification.id)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text-secondary)',
              cursor: 'pointer',
              fontSize: '16px',
              padding: '0',
              // 44px target without growing the card.
              minWidth: '44px',
              minHeight: '44px',
              margin: '-10px -14px -10px 0',
              opacity: 1,
              flexShrink: 0,
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = '1';
              e.currentTarget.style.color = 'var(--color-text-primary)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = '1';
              e.currentTarget.style.color = 'var(--color-text-secondary)';
            }}
          >
            <i aria-hidden="true" className="fas fa-times" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      role="region"
      ref={region}
      aria-label="Notifications"
      aria-live="polite"
      aria-relevant="additions text"
      style={{
        position: 'fixed',
        top: '20px',
        right: '20px',
        zIndex: 900,
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        maxWidth: '400px',
        maxHeight: 'calc(100dvh - 40px)',
        fontFamily: '"Montserrat", "Arial", sans-serif',
      }}
    >
      {pinned.length > 0 && (
        // Scrolls only if one card is taller than half the screen.
        <div ref={pinnedSlot} style={{ ...scrollBox, flexShrink: 0, maxHeight: '50vh' }}>
          {pinned.map(renderCard)}
        </div>
      )}
      <div
        data-notification-stack=""
        style={{
          // Its padding alone would leave an unseen box that takes clicks while it is empty.
          ...(stacked.length > 0 && scrollBox),
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          minHeight: 0,
        }}
      >
        {stacked.map(renderCard)}
      </div>

      <style>{`
        /* Hidden for the eye only: hidden content is not announced, and it has to be at once. */
        [data-notices-wait='true'] {
          opacity: 0;
          pointer-events: none;
        }
        [data-notices-wait='true'] button {
          visibility: hidden;
        }
        @keyframes slideInRight {
          from {
            transform: translateX(100%);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
      `}</style>
    </div>
  );
}
