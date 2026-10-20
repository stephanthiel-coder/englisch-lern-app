import { describe, expect, it } from 'vitest';
import { applyRating, initialLearningState, isDue, unmaster, REVIEW_STEPS } from '../src/domain/srs';

const T = '2026-03-10';
const opts = { today: T, now: 1 };

describe('spaced repetition', () => {
  it('first successful recall of a new item schedules it for tomorrow', () => {
    const s = applyRating(initialLearningState(), 'good', opts);
    expect(s.status).toBe('learning');
    expect(s.nextReviewDate).toBe('2026-03-11');
    expect(s.firstLearnedAt).toBe(1);
  });

  it('successive successes grow the interval', () => {
    let s = applyRating(initialLearningState(), 'good', opts);
    const intervals: number[] = [];
    for (let i = 0; i < 5; i++) {
      s = applyRating(s, 'good', opts);
      intervals.push(s.intervalDays);
    }
    expect(intervals).toEqual(REVIEW_STEPS.slice(1, 6));
  });

  it('"hard" resets to level 0, flags difficult and schedules tomorrow', () => {
    let s = applyRating(initialLearningState(), 'good', opts);
    for (let i = 0; i < 4; i++) s = applyRating(s, 'good', opts);
    expect(s.intervalDays).toBeGreaterThan(4);
    s = applyRating(s, 'hard', opts);
    expect(s.difficult).toBe(true);
    expect(s.level).toBe(0);
    expect(s.nextReviewDate).toBe('2026-03-11');
    expect(s.lapses).toBe(1);
    expect(s.hardStreak).toBe(1);
    s = applyRating(s, 'hard', opts);
    expect(s.hardStreak).toBe(2);
    expect(s.hardCount).toBe(2);
  });

  it('difficult items climb at half speed and the flag clears after 3 successes', () => {
    let easy = applyRating(initialLearningState(), 'good', opts);
    let hard = applyRating(initialLearningState(), 'hard', opts);
    easy = applyRating(easy, 'good', opts); // level 1
    easy = applyRating(easy, 'good', opts); // level 2
    hard = applyRating(hard, 'good', opts); // level 1, still difficult
    hard = applyRating(hard, 'good', opts); // level 2, still difficult
    expect(hard.difficult).toBe(true);
    expect(hard.intervalDays).toBeLessThan(easy.intervalDays);
    hard = applyRating(hard, 'good', opts);
    expect(hard.difficult).toBe(false);
  });

  it('a success after failing the same day does not jump ahead', () => {
    let s = applyRating(initialLearningState(), 'hard', opts);
    s = applyRating(s, 'good', { ...opts, retryToday: true });
    expect(s.nextReviewDate).toBe('2026-03-11');
    expect(s.level).toBe(0);
  });

  it('mastered leaves the review queue but keeps all data', () => {
    let s = applyRating(initialLearningState(), 'hard', opts);
    s = applyRating(s, 'mastered', { today: T, now: 5 });
    expect(s.status).toBe('mastered');
    expect(s.masteredAt).toBe(5);
    expect(s.nextReviewDate).toBeUndefined();
    expect(isDue(s, '2030-01-01')).toBe(false);
    expect(s.hardCount).toBe(1);
  });

  it('unmaster brings the item back, due today', () => {
    const s = unmaster(applyRating(initialLearningState(), 'mastered', opts), '2026-04-01');
    expect(s.status).toBe('learning');
    expect(isDue(s, '2026-04-01')).toBe(true);
  });
});

describe('known words keep coming back until mastered', () => {
  it('never leaves review and never exceeds the interval cap', () => {
    let s = applyRating(initialLearningState(), 'good', { ...opts, maxIntervalDays: 30 });
    for (let i = 0; i < 20; i++) {
      s = applyRating(s, 'good', { ...opts, maxIntervalDays: 30 });
      expect(s.status).toBe('learning');
      expect(s.nextReviewDate).toBeDefined();
      expect(s.intervalDays).toBeLessThanOrEqual(30);
    }
    expect(s.intervalDays).toBe(30);
    expect(applyRating(s, 'good', { ...opts, maxIntervalDays: 7 }).intervalDays).toBe(7);
  });
});
