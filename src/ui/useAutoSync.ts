// Automatic device sync: when the app opens or comes back to the foreground (fetch the other
// devices' progress), every few minutes while it is in use, and when it is put away (upload).
// Uploads only happen when something changed locally, to stay well within the free server quota.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSyncState, hasLocalChanges, SYNC_URL, syncNow } from '../services/sync';

export type SyncStatus = { state: 'off' | 'idle' | 'syncing' | 'error'; lastSyncAt?: number; error?: string };

const INTERVAL_MS = 3 * 60 * 1000;

export function useAutoSync(onPulled: () => Promise<void>) {
  const [status, setStatus] = useState<SyncStatus>({ state: 'off' });
  const busy = useRef(false);

  const run = useCallback(
    async (onlyIfChanged: boolean) => {
      if (!SYNC_URL || busy.current || !navigator.onLine) return;
      const state = await getSyncState();
      if (!state) {
        setStatus({ state: 'off' });
        return;
      }
      if (onlyIfChanged && !(await hasLocalChanges())) return;
      busy.current = true;
      setStatus({ state: 'syncing', lastSyncAt: state.lastSyncAt });
      try {
        const r = await syncNow();
        setStatus({ state: 'idle', lastSyncAt: r.at });
        if (r.pulled) await onPulled();
      } catch (e) {
        setStatus({ state: 'error', lastSyncAt: state.lastSyncAt, error: e instanceof Error ? e.message : String(e) });
      } finally {
        busy.current = false;
      }
    },
    [onPulled],
  );

  useEffect(() => {
    void run(false);
    const onVisibility = () => void run(document.hidden);
    const onOnline = () => void run(false);
    const onHide = () => void run(true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onHide);
    const timer = window.setInterval(() => {
      if (!document.hidden) void run(true);
    }, INTERVAL_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onHide);
      window.clearInterval(timer);
    };
  }, [run]);

  return useMemo(() => ({ status, syncNow: () => run(false) }), [status, run]);
}
