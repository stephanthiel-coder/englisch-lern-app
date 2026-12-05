// App-wide data context: a read cache of the database plus a refresh function.
// The database stays the single source of truth; after every mutation the UI reloads.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dateKey } from '../domain/dates';
import type { DailyPlan, Item, ReviewLog, Settings } from '../domain/types';
import * as repo from '../services/repo';
import { useAutoSync, type SyncStatus } from './useAutoSync';

interface AppData {
  ready: boolean;
  error: string | null;
  today: string;
  items: Item[];
  byId: Map<string, Item>;
  plan: DailyPlan | null;
  logs: ReviewLog[];
  settings: Settings;
  refresh: () => Promise<void>;
  setPlan: (p: DailyPlan) => void;
  toast: (msg: string) => void;
  toastMsg: string | null;
  sync: { status: SyncStatus; syncNow: () => Promise<void> };
}

const Ctx = createContext<AppData | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ items: Item[]; plan: DailyPlan | null; logs: ReviewLog[]; settings: Settings | null; today: string }>({
    items: [],
    plan: null,
    logs: [],
    settings: null,
    today: dateKey(),
  });
  const [error, setError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const today = dateKey();
      // reviews that became due after the plan was made (e.g. a re-activated word) join today's queue
      await repo.getOrCreatePlan(today);
      const plan = await repo.addDueReviewsToToday();
      const [items, logs, settings] = await Promise.all([repo.getAllItems(), repo.getAllLogs(), repo.getSettings()]);
      setState({ items, plan, logs, settings, today });
      setError(null);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    // a new day starts while the app is open (or it is resumed the next morning)
    const onFocus = () => {
      if (dateKey() !== state.today) void refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh, state.today]);

  const sync = useAutoSync(refresh);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((m) => (m === msg ? null : m)), 3200);
  }, []);

  const value = useMemo<AppData>(
    () => ({
      ready: !!state.settings,
      error,
      today: state.today,
      items: state.items,
      byId: new Map(state.items.map((i) => [i.id, i])),
      plan: state.plan,
      logs: state.logs,
      settings: state.settings ?? (null as unknown as Settings),
      refresh,
      setPlan: (plan) => setState((s) => ({ ...s, plan })),
      toast,
      toastMsg,
      sync,
    }),
    [state, error, refresh, toast, toastMsg, sync],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

// ---------- tiny hash router ----------

export type Route = 'today' | 'learn' | 'practice' | 'dictionary' | 'stats' | 'settings';

function readRoute(): { route: Route; param?: string } {
  const [, route = 'today', param] = window.location.hash.replace(/^#/, '').split('/');
  const valid: Route[] = ['today', 'learn', 'practice', 'dictionary', 'stats', 'settings'];
  return { route: valid.includes(route as Route) ? (route as Route) : 'today', param: param ? decodeURIComponent(param) : undefined };
}

export function useRoute() {
  const [r, setR] = useState(readRoute);
  useEffect(() => {
    const on = () => setR(readRoute());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function navigate(route: Route, param?: string) {
  window.location.hash = `/${route}${param ? `/${encodeURIComponent(param)}` : ''}`;
}
