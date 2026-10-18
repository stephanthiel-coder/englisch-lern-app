import { describe, expect, it } from 'vitest';
import { buildLearningPath } from '../src/data/seed';
import { createDailyPlan, planProgress, selectDueReviews, selectNewSeedItems } from '../src/domain/plan';
import { answerIntro, answerQuiz } from '../src/domain/session';
import { makeItem } from './helpers';

const settings = { newPerDay: 25, customPerDay: 5, maxReviewsPerDay: 100 };

describe('daily plan', () => {
  it('follows the learning path deterministically and skips learned/mastered items', () => {
    const items = Array.from({ length: 60 }, () => makeItem());
    items[0].status = 'mastered';
    items[1].status = 'learning';
    const a = selectNewSeedItems(items, 25).map((i) => i.id);
    const b = selectNewSeedItems([...items].reverse(), 25).map((i) => i.id);
    expect(a).toEqual(b);
    expect(a).toHaveLength(25);
    expect(a).not.toContain(items[0].id);
    expect(a).not.toContain(items[1].id);
    expect(a[0]).toBe(items[2].id);
  });

  it('day 2 continues where day 1 ended', () => {
    const items = Array.from({ length: 60 }, () => makeItem());
    const day1 = selectNewSeedItems(items, 25);
    day1.forEach((i) => (i.status = 'learning'));
    const day2 = selectNewSeedItems(items, 25);
    expect(day2[0].pathIndex).toBe(day1[24].pathIndex! + 1);
  });

  it('skips a seed word the user already learns as an own entry, unless it is a distinct meaning', () => {
    const seed = makeItem({ english: 'to figure out' });
    const own = makeItem({ english: 'figure out', source: 'custom', status: 'learning', id: 'c1' });
    expect(selectNewSeedItems([seed, own], 5)).toHaveLength(0);
    own.distinctMeaning = true;
    expect(selectNewSeedItems([seed, own], 5)).toHaveLength(1);
  });

  it('includes queued own entries up to the daily limit and due reviews, difficult first', () => {
    const today = '2026-03-10';
    const custom = Array.from({ length: 8 }, (_, i) => makeItem({ source: 'custom', id: `c${i}`, queuedFrom: today }));
    const later = makeItem({ source: 'custom', id: 'later' }); // "für später": never planned
    const r1 = makeItem({ status: 'learning', nextReviewDate: '2026-03-09' });
    const r2 = makeItem({ status: 'learning', nextReviewDate: '2026-03-10', difficult: true });
    const notDue = makeItem({ status: 'learning', nextReviewDate: '2026-03-11' });
    const plan = createDailyPlan({ today, now: 0, items: [...custom, later, r1, r2, notDue], settings });
    expect(plan.customIds).toHaveLength(5);
    expect(plan.customIds).not.toContain('later');
    expect(plan.reviewIds).toEqual([r2.id, r1.id]);
    expect(selectDueReviews([notDue], today, 10)).toHaveLength(0);
  });

  it('progress counts finished steps and completes when the queue is empty', () => {
    const today = '2026-03-10';
    const a = makeItem();
    const b = makeItem({ status: 'learning', nextReviewDate: today });
    let plan = createDailyPlan({ today, now: 0, items: [a, b], settings: { ...settings, newPerDay: 1 } });
    expect(planProgress(plan)).toEqual({ total: 2, done: 0, complete: false });
    // queue: intro a, quiz b, quiz a
    let r = answerIntro(plan, a, 'continue', today, 1);
    plan = r.plan;
    r = answerQuiz(plan, b, 'good', today, 2);
    plan = r.plan;
    r = answerQuiz(plan, { ...a, ...r.item, id: a.id, status: 'learning' }, 'good', today, 3);
    plan = r.plan;
    expect(planProgress(plan)).toEqual({ total: 2, done: 2, complete: true });
  });

  it('learning path interleaves categories with the configured ratio', () => {
    const mk = (p: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, english: `${p}${i}`, german: 'x', pos: 'verb' as const }));
    const path = buildLearningPath([
      { list: mk('v', 100), perBlock: 3 },
      { list: mk('p', 100), perBlock: 2 },
    ]);
    const first = path.slice(0, 5).map((e) => e.id[0]).sort().join('');
    expect(first).toBe('ppvvv');
    expect(path).toHaveLength(200);
  });
});

describe('session queue', () => {
  const today = '2026-03-10';
  it('a "hard" answer puts the card back a few positions later, sooner on repeated failure', () => {
    const items = Array.from({ length: 10 }, () => makeItem({ status: 'learning', nextReviewDate: today }));
    let plan = createDailyPlan({ today, now: 0, items, settings: { ...settings, newPerDay: 0 } });
    const first = items.find((i) => i.id === plan.queue[0].itemId)!;
    let r = answerQuiz(plan, first, 'hard', today, 1);
    expect(r.plan.queue.findIndex((q) => q.itemId === first.id)).toBe(4);
    expect(r.plan.doneIds).not.toContain(first.id);
    // move it to the front and fail again: gap shrinks to 2
    plan = { ...r.plan, queue: [r.plan.queue[4], ...r.plan.queue.filter((_, i) => i !== 4)] };
    r = answerQuiz(plan, r.item, 'hard', today, 2);
    expect(r.plan.queue.findIndex((q) => q.itemId === first.id)).toBe(2);
  });

  it('"mastered" removes all remaining cards of the item', () => {
    const a = makeItem();
    const plan = createDailyPlan({ today, now: 0, items: [a], settings: { ...settings, newPerDay: 1 } });
    expect(plan.queue).toHaveLength(2);
    const r = answerIntro(plan, a, 'mastered', today, 1);
    expect(r.plan.queue).toHaveLength(0);
    expect(r.item.status).toBe('mastered');
  });
});
