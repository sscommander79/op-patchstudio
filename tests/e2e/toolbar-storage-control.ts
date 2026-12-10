import type { Page } from '@playwright/test';

// Browser API fault/latency injection only: no application modules or dispatch hooks.
export async function installToolbarStorageControl(page: Page) {
  await page.addInitScript(() => {
    const control = {
      checking: true,
      saving: false,
      fail: false,
      puts: 0,
      pending: [] as Array<() => void>,
      release() {
        this.checking = false;
        this.saving = false;
        this.pending.splice(0).forEach((resume) => resume());
      },
    };
    Object.assign(window, { toolbarStorage: control });
    const success = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!;
    Object.defineProperty(IDBRequest.prototype, 'onsuccess', {
      ...success,
      set(handler: ((this: IDBRequest, event: Event) => void) | null) {
        success.set!.call(
          this,
          handler &&
            function (this: IDBRequest, event: Event) {
              const source = this.source;
              if (
                control.checking &&
                source instanceof IDBObjectStore &&
                source.name === 'sessions' &&
                source.transaction.mode === 'readonly'
              ) {
                control.pending.push(() => handler.call(this, event));
              } else handler.call(this, event);
            },
        );
      },
    });
    const complete = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete')!;
    Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
      ...complete,
      set(handler: ((this: IDBTransaction, event: Event) => void) | null) {
        complete.set!.call(
          this,
          handler &&
            function (this: IDBTransaction, event: Event) {
              if (
                control.saving &&
                this.mode === 'readwrite' &&
                this.objectStoreNames.contains('sessions')
              ) {
                // The native commit completes; the app's real save promise stays pending.
                control.pending.push(() => handler.call(this, event));
              } else handler.call(this, event);
            },
        );
      },
    });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'sessions') {
        control.puts++;
        if (control.fail)
          throw new DOMException('Toolbar storage quota exceeded', 'QuotaExceededError');
      }
      return put.apply(this, args);
    };
  });
}

declare global {
  interface Window {
    toolbarStorage: {
      checking: boolean;
      saving: boolean;
      fail: boolean;
      puts: number;
      pending: Array<() => void>;
      release(): void;
    };
  }
}

export async function writeCompetingRevision(page: Page) {
  // A native IndexedDB writer in a separate same-origin document, usable in preview builds.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('op-patchstudio-db');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('sessions', 'readwrite');
        const store = tx.objectStore('sessions');
        const get = store.get('current-session');
        get.onsuccess = () => store.put({ ...get.result, revisionToken: crypto.randomUUID() });
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
}
