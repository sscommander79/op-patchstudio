import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { hasBlockingModal } from '../../utils/keyboardOwnership';

const reloadCurrentPage = () => window.location.reload();
/** After a press the browser still sends its click, on a touch screen a little later. */
const CLICK_COMES_WITHIN = 500;

/**
 * Tells that an update is ready. It has its own place above the footer, so that it covers no control,
 * and it does not come during a press, which would then end on something else.
 */
export function PWAUpdatePrompt({ reloadPage = reloadCurrentPage }: { reloadPage?: () => void }) {
  const [notice, setNotice] = useState<'update' | 'blocked' | null>(null);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const reloadConsent = useRef(false);
  /** The new version has taken over already, so that only the reload is left to do. */
  const reloadIsDue = useRef(false);
  /** Later was chosen. What an Update now before it still brings is not told any more. */
  const isDeferred = useRef(false);
  const [pressed, setPressed] = useState(false);
  const isShown = useRef(false);

  useEffect(() => {
    let over: ReturnType<typeof setTimeout> | undefined;
    const open = new Set<number>();
    const press = ({ pointerId }: PointerEvent) => {
      clearTimeout(over);
      open.add(pointerId);
      setPressed(true);
    };
    const release = ({ pointerId }: PointerEvent) => {
      open.delete(pointerId);
      if (open.size) return;
      clearTimeout(over);
      over = setTimeout(() => setPressed(false), CLICK_COMES_WITHIN);
    };
    // The release of a press can go to another window, and then it never comes here.
    const leave = () => {
      clearTimeout(over);
      open.clear();
      setPressed(false);
    };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', leave);
    return () => {
      clearTimeout(over);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      window.removeEventListener('blur', leave);
    };
  }, []);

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
      if (!isDeferred.current) setNotice('blocked');
    };
    navigator.serviceWorker?.addEventListener('message', handleWorkerMessage);
    registerSW({
      onNeedRefresh: () => {
        refreshPending = true;
        isDeferred.current = false;
        claimWaitingWorker();
        setNotice('update');
      },
      onRegisteredSW: (_url, currentRegistration) => {
        registration.current = currentRegistration;
        claimWaitingWorker();
      },
      onNeedReload: () => {
        reloadIsDue.current = true;
        if (!reloadConsent.current) return;
        if (!hasBlockingModal()) return reloadPage();
        reloadConsent.current = false;
        setNotice('update');
      },
    });
    return () => {
      reloadConsent.current = false;
      navigator.serviceWorker?.removeEventListener('message', handleWorkerMessage);
    };
  }, [reloadPage]);

  isShown.current = !!notice && (isShown.current || !pressed);
  if (!isShown.current) return null;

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
            if (!waitingWorker && reloadIsDue.current) {
              if (!hasBlockingModal()) reloadPage();
              return;
            }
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
        <button
          type="button"
          onClick={() => {
            reloadConsent.current = false;
            isDeferred.current = true;
            setNotice(null);
          }}
        >
          Later
        </button>
      </div>
    </aside>
  );
}
