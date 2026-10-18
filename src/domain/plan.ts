// Daily plan: generated once per calendar day and then persisted, so re-opening the
// app never changes it. Selection is deterministic: the built-in learning path is
// followed in pathIndex order, custom items in the order they were queued.

import type { DailyPlan, Item, LevelFocus, QueueEntry, Settings } from './types';

export interface PlanInput {
  today: string;
  now: number;
  items: Item[];
  settings: Pick<Settings, 'newPerDay' | 'customPerDay' | 'maxReviewsPerDay'> & { levelFocus?: LevelFocus };
}

/**
 * A seed item is skipped as "new" if the user already learns or knows the same word
 * through an own entry, unless that entry was explicitly created as a different meaning.
 * (Seed entries sharing a word – e.g. the noun "change" and the verb "to change" – are
 * curated as distinct meanings and never block each other.)
 */
export function knownElsewhere(item: Item, byKey: Map<string, Item[]>): boolean {
  return (byKey.get(item.key) ?? []).some(
    (other) => other.id !== item.id && other.source === 'custom' && other.status !== 'new' && !other.distinctMeaning,
  );
}

export function matchesFocus(item: Item, focus: LevelFocus = 'path'): boolean {
  if (focus === 'path') return true;
  if (focus === 'B1B2') return item.cefr === 'B1' || item.cefr === 'B2';
  return item.cefr === focus;
}

export function selectNewSeedItems(items: Item[], count: number, exclude: Set<string> = new Set(), focus: LevelFocus = 'path'): Item[] {
  if (count <= 0) return [];
  const byKey = new Map<string, Item[]>();
  for (const it of items) byKey.set(it.key, [...(byKey.get(it.key) ?? []), it]);
  return items
    .filter((it) => it.source === 'seed' && it.status === 'new' && !exclude.has(it.id) && matchesFocus(it, focus) && !knownElsewhere(it, byKey))
    .sort((a, b) => (a.pathIndex ?? 0) - (b.pathIndex ?? 0))
    .slice(0, count);
}

export function selectCustomItems(items: Item[], today: string, count: number, exclude: Set<string> = new Set()): Item[] {
  if (count <= 0) return [];
  return items
    .filter((it) => it.source === 'custom' && it.status === 'new' && it.queuedFrom && it.queuedFrom <= today && !exclude.has(it.id))
    .sort((a, b) => (a.queuedFrom! < b.queuedFrom! ? -1 : a.queuedFrom! > b.queuedFrom! ? 1 : a.createdAt - b.createdAt))
    .slice(0, count);
}

/** Due reviews: difficult first, then most overdue, then least recently reviewed. */
export function selectDueReviews(items: Item[], today: string, max: number): Item[] {
  return items
    .filter((it) => it.status === 'learning' && it.nextReviewDate && it.nextReviewDate <= today)
    .sort((a, b) => {
      if (a.difficult !== b.difficult) return a.difficult ? -1 : 1;
      if (a.nextReviewDate !== b.nextReviewDate) return a.nextReviewDate! < b.nextReviewDate! ? -1 : 1;
      return (a.lastReviewedAt ?? 0) - (b.lastReviewedAt ?? 0) || a.id.localeCompare(b.id);
    })
    .slice(0, max);
}

/**
 * Card order: new items are introduced in blocks of 5; after each block a few reviews
 * are mixed in before the block's quiz cards, so recall isn't immediate.
 */
export function buildQueue(newIds: string[], reviewIds: string[]): QueueEntry[] {
  const queue: QueueEntry[] = [];
  const reviews = [...reviewIds];
  for (let i = 0; i < newIds.length; i += 5) {
    const block = newIds.slice(i, i + 5);
    block.forEach((id) => queue.push({ itemId: id, kind: 'intro' }));
    reviews.splice(0, 5).forEach((id) => queue.push({ itemId: id, kind: 'quiz' }));
    block.forEach((id) => queue.push({ itemId: id, kind: 'quiz' }));
  }
  reviews.forEach((id) => queue.push({ itemId: id, kind: 'quiz' }));
  return queue;
}

export function createDailyPlan({ today, now, items, settings }: PlanInput): DailyPlan {
  const custom = selectCustomItems(items, today, settings.customPerDay);
  const fresh = selectNewSeedItems(items, settings.newPerDay, new Set(), settings.levelFocus);
  const reviews = selectDueReviews(items, today, settings.maxReviewsPerDay);
  // custom items first within the new block: the user explicitly asked for them
  const newIds = [...custom.map((i) => i.id), ...fresh.map((i) => i.id)];
  return {
    date: today,
    createdAt: now,
    newIds: fresh.map((i) => i.id),
    customIds: custom.map((i) => i.id),
    reviewIds: reviews.map((i) => i.id),
    queue: buildQueue(newIds, reviews.map((i) => i.id)),
    doneIds: [],
    hardTodayIds: [],
  };
}

export function planItemIds(plan: DailyPlan): string[] {
  return [...plan.customIds, ...plan.newIds, ...plan.reviewIds];
}

export interface PlanProgress {
  total: number;
  done: number;
  complete: boolean;
}

export function planProgress(plan: DailyPlan): PlanProgress {
  const ids = new Set(planItemIds(plan));
  const done = plan.doneIds.filter((id) => ids.has(id)).length;
  return { total: ids.size, done, complete: plan.queue.length === 0 };
}

/** Adds items to today's plan (e.g. "jetzt lernen" or "10 weitere neue Wörter"). */
export function extendPlan(plan: DailyPlan, ids: { newIds?: string[]; customIds?: string[]; reviewIds?: string[] }): DailyPlan {
  const existing = new Set(planItemIds(plan));
  const newIds = (ids.newIds ?? []).filter((id) => !existing.has(id));
  const customIds = (ids.customIds ?? []).filter((id) => !existing.has(id));
  const reviewIds = (ids.reviewIds ?? []).filter((id) => !existing.has(id));
  return {
    ...plan,
    newIds: [...plan.newIds, ...newIds],
    customIds: [...plan.customIds, ...customIds],
    reviewIds: [...plan.reviewIds, ...reviewIds],
    queue: [...plan.queue, ...buildQueue([...customIds, ...newIds], reviewIds)],
  };
}
