import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

const reloadCurrentPage = () => window.location.reload();

export function PWAUpdatePrompt({ reloadPage = reloadCurrentPage }: { reloadPage?: () => void }) {
  const [notice, setNotice] = useState<'update' | 'blocked' | null>(null);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const reloadConsent = useRef(false);

  useEffect(() => {
    let refreshPending = false;
    let claimedWorker: ServiceWorker | null = null;
    const claimWaitingWorker = () => {
      const worker = registration.current?.waiting ?? null;
      if (!refreshPending || !worker || worker === claimedWorker) return;
      claimedWorker = worker;
      worker.postMessage({ type: 'OPSTUDIO_CLAIM_WAITING' });
    };
    const handleWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'OPSTUDIO_UPDATE_BLOCKED_OPEN_TABS') return;
      reloadConsent.current = false;
      setNotice('blocked');
    };
    navigator.serviceWorker?.addEventListener('message', handleWorkerMessage);
    registerSW({
      onNeedRefresh: () => {
        refreshPending = true;
        claimWaitingWorker();
        setNotice('update');
      },
      onRegisteredSW: (_url, currentRegistration) => {
        registration.current = currentRegistration;
        claimWaitingWorker();
      },
      onNeedReload: () => {
        if (reloadConsent.current) reloadPage();
      },
    });
    return () => navigator.serviceWorker?.removeEventListener('message', handleWorkerMessage);
  }, [reloadPage]);

  if (!notice) return null;

  return (
    <aside className="studio-pwa-notice" role="status" aria-live="polite">
      <p>
        {notice === 'update'
          ? 'An update is ready. Update now reloads this page, so anything that has not been saved may be lost. Download a project backup first if you need one. Later keeps this version running and leaves your current work as it is.'
          : 'Close other OP-PatchStudio tabs before updating, then choose Update now again. Nothing has changed in this tab.'}
      </p>
      <div className="studio-pwa-notice__actions">
        <button
          type="button"
          onClick={() => {
            const waitingWorker = registration.current?.waiting;
            if (!waitingWorker) {
              reloadConsent.current = false;
              setNotice('blocked');
              return;
            }
            reloadConsent.current = true;
            waitingWorker.postMessage({ type: 'OPSTUDIO_ACTIVATE_IF_SOLE_CLIENT' });
          }}
        >
          Update now
        </button>
        <button type="button" onClick={() => setNotice(null)}>
          Later
        </button>
      </div>
    </aside>
  );
}
