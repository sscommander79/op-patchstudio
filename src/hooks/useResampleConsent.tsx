import { useCallback, useEffect, useRef, useState } from 'react';
import { useOwnedDialog } from './useOwnedDialog';

/** Both intake routes wait for the same explicit, cancelable decision before decoding fallback audio. */
export function useResampleConsent() {
  const [message, setMessage] = useState<string | null>(null);
  const pending = useRef<((accepted: boolean) => void) | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const decide = useCallback((accepted: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    setMessage(null);
    resolve?.(accepted);
  }, []);
  const cancelConsent = useCallback(() => decide(false), [decide]);
  const requestConsent = useCallback((notice: string) => {
    pending.current?.(false);
    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMessage(notice);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
    });
  }, []);
  useEffect(
    () => () => {
      pending.current?.(false);
      pending.current = null;
    },
    [],
  );
  useOwnedDialog({
    active: message !== null,
    dialogRef: dialog,
    onClose: cancelConsent,
    returnFocus: returnFocus.current,
  });
  const consentDialog =
    message !== null ? (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 10001,
          background: 'rgba(0,0,0,.5)',
          display: 'grid',
          placeItems: 'center',
        }}
      >
        <div
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-label="Native sample rate unavailable"
          tabIndex={-1}
          style={{
            background: 'var(--color-bg-primary)',
            color: 'var(--color-text-primary)',
            padding: 24,
            maxWidth: 560,
          }}
        >
          <p>{message}</p>
          <p>
            The decoded audio will use the device rate. A persistent notice will show both rates,
            and export will require an explicit sample rate.
          </p>
          <button onClick={() => decide(true)}>Import resampled</button>
          <button onClick={cancelConsent}>Cancel</button>
        </div>
      </div>
    ) : null;
  return { requestConsent, cancelConsent, consentDialog, awaitingConsent: message !== null };
}
