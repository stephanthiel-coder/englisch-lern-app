// Advancing today's session queue after an answer. Pure: takes plan + item, returns new ones.

import { applyRating } from './srs';
import type { CardKind, DailyPlan, Item, Rating } from './types';

/** Gap (in cards) before an item rated "hard" comes back; shrinks with each further "hard". */
export function retryGap(retry: number): number {
  return retry <= 1 ? 4 : 2;
}
export const MAX_RETRIES_PER_DAY = 3;

export type IntroAction = 'continue' | 'hard' | 'mastered';

export interface StepResult {
  plan: DailyPlan;
  item: Item;
}

function withoutItem(plan: DailyPlan, itemId: string) {
  return plan.queue.filter((q) => q.itemId !== itemId);
}

function markDone(plan: DailyPlan, itemId: string): string[] {
  return plan.doneIds.includes(itemId) ? plan.doneIds : [...plan.doneIds, itemId];
}

/** Intro card of a new item: the item is now "gelernt" (actively worked on). */
export function answerIntro(plan: DailyPlan, item: Item, action: IntroAction, today: string, now: number): StepResult {
  const rest = plan.queue.slice(1);
  if (action === 'mastered') {
    const next = { ...item, ...applyRating(item, 'mastered', { today, now }), updatedAt: now };
    return { item: next, plan: { ...plan, queue: rest.filter((q) => q.itemId !== item.id), doneIds: markDone(plan, item.id) } };
  }
  let next: Item = {
    ...item,
    status: 'learning',
    firstSeenAt: item.firstSeenAt ?? now,
    firstLearnedAt: item.firstLearnedAt ?? now,
    nextReviewDate: item.nextReviewDate ?? today,
    updatedAt: now,
  };
  if (action === 'hard') next = { ...next, difficult: true, hardCount: next.hardCount + 1 };
  // make sure a quiz card for this item is still ahead
  const queue = rest.some((q) => q.itemId === item.id && q.kind === 'quiz') ? rest : [...rest, { itemId: item.id, kind: 'quiz' as CardKind }];
  return { item: next, plan: { ...plan, queue } };
}

/** Quiz card: apply spaced repetition and possibly re-insert the card later today. */
export function answerQuiz(plan: DailyPlan, item: Item, rating: Rating, today: string, now: number, maxIntervalDays?: number): StepResult {
  const current = plan.queue[0];
  const retryToday = plan.hardTodayIds.includes(item.id);
  const next: Item = { ...item, ...applyRating(item, rating, { today, now, retryToday, maxIntervalDays }), updatedAt: now };
  let queue = plan.queue.slice(1);
  let doneIds = plan.doneIds;
  let hardTodayIds = plan.hardTodayIds;

  if (rating === 'mastered') {
    queue = withoutItem({ ...plan, queue }, item.id);
    doneIds = markDone(plan, item.id);
  } else if (rating === 'hard') {
    hardTodayIds = hardTodayIds.includes(item.id) ? hardTodayIds : [...hardTodayIds, item.id];
    const retry = (current?.retry ?? 0) + 1;
    if (retry <= MAX_RETRIES_PER_DAY) {
      const pos = Math.min(queue.length, retryGap(retry));
      queue = [...queue.slice(0, pos), { itemId: item.id, kind: 'quiz', retry }, ...queue.slice(pos)];
    } else {
      doneIds = markDone(plan, item.id);
    }
  } else {
    doneIds = markDone(plan, item.id);
  }
  return { item: next, plan: { ...plan, queue, doneIds, hardTodayIds } };
}
