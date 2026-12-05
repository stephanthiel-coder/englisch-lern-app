// Merging the learning state of two devices. Pure functions, no storage, no network.
//
// Rules (nothing is ever deleted by a merge):
//  - items: per id, the version changed last (updatedAt) wins; untouched local entries always take
//    the synced version; unknown items are added
//  - logs: union, de-duplicated by (itemId, ts)
//  - daily plans: per date, the plan with more progress wins (so a session started on the phone
//    continues on the tablet at the same card)
//  - settings: the most recently changed settings win

import type { DailyPlan, Item, ReviewLog, Settings } from './types';

export const SNAPSHOT_VERSION = 1;

export interface Snapshot {
  v: number;
  /** device that wrote the snapshot */
  device: string;
  at: number;
  items: Item[];
  logs: ReviewLog[];
  plans: DailyPlan[];
  settings?: Partial<Settings>;
  settingsUpdatedAt?: number;
}

/** Items worth syncing: everything the user touched. Untouched built-in entries exist on every device anyway. */
export function isSyncRelevant(item: Item): boolean {
  return (
    item.source === 'custom' ||
    item.status !== 'new' ||
    !!item.userEdited ||
    !!item.personalNote ||
    !!item.queuedFrom ||
    item.difficult ||
    item.reps > 0 ||
    item.firstSeenAt != null
  );
}

export function planScore(p: DailyPlan): number {
  return p.doneIds.length * 1000 - p.queue.length;
}

export function pickPlan(a: DailyPlan | undefined, b: DailyPlan | undefined): DailyPlan | undefined {
  if (!a) return b;
  if (!b) return a;
  const sa = planScore(a);
  const sb = planScore(b);
  if (sa !== sb) return sa > sb ? a : b;
  return a.createdAt <= b.createdAt ? a : b;
}

export interface MergeResult {
  /** items to write locally (new or newer remote versions) */
  items: Item[];
  logs: ReviewLog[];
  plans: DailyPlan[];
  settings?: Partial<Settings>;
  settingsUpdatedAt?: number;
  changed: boolean;
}

/** What has to change locally so that it contains everything from `remote`. */
export function mergeRemote(
  local: { items: Item[]; logs: ReviewLog[]; plans: DailyPlan[]; settingsUpdatedAt?: number },
  remote: Snapshot,
): MergeResult {
  const byId = new Map(local.items.map((i) => [i.id, i]));
  const items = remote.items.filter((r) => {
    const cur = byId.get(r.id);
    // an entry never touched on this device (e.g. freshly installed built-in word) always takes the
    // synced state, even if its timestamp is newer; otherwise the version changed last wins
    return !cur || !isSyncRelevant(cur) || (r.updatedAt ?? 0) > (cur.updatedAt ?? 0);
  });

  const logKey = (l: ReviewLog) => `${l.itemId}|${l.ts}`;
  const have = new Set(local.logs.map(logKey));
  const logs = remote.logs.filter((l) => !have.has(logKey(l))).map(({ id: _id, ...l }) => l);

  const localPlans = new Map(local.plans.map((p) => [p.date, p]));
  const plans = remote.plans.filter((r) => {
    const cur = localPlans.get(r.date);
    return pickPlan(cur, r) === r && cur !== r && JSON.stringify(cur) !== JSON.stringify(r);
  });

  const newerSettings = remote.settings && (remote.settingsUpdatedAt ?? 0) > (local.settingsUpdatedAt ?? 0);
  return {
    items,
    logs,
    plans,
    settings: newerSettings ? remote.settings : undefined,
    settingsUpdatedAt: newerSettings ? remote.settingsUpdatedAt : undefined,
    changed: items.length > 0 || logs.length > 0 || plans.length > 0 || !!newerSettings,
  };
}

/** Stable fingerprint of a snapshot's content (ignores who wrote it and when). */
export function snapshotFingerprint(s: Snapshot): string {
  let h = 2166136261;
  const text = JSON.stringify([s.items, s.logs.map((l) => [l.itemId, l.ts]), s.plans, s.settings ?? null]);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${text.length}-${(h >>> 0).toString(36)}`;
}
