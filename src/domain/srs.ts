// Simple, transparent spaced repetition (Leitner-style).
//
// - "good" (gewusst): the item climbs one level; the next review is REVIEW_STEPS[level] days later.
//   Difficult items climb at half speed. After 3 successes in a row the difficult flag is cleared.
// - "hard" (fällt mir schwer): back to level 0, due again tomorrow, flagged as difficult.
//   Within today's session it is asked again soon (see session.ts); each further "hard" in a row
//   brings it back even sooner.
// - "mastered" (kann ich sicher): leaves the regular review queue immediately; nothing is deleted.
// - Known words ("gewusst") stay in review until the user marks them as mastered; the gap between
//   reviews never exceeds maxIntervalDays (setting, default 30), so nothing disappears for months.
//
// Pure functions only – no storage, no UI – so the logic is fully unit-testable.

import { addDays } from './dates';
import type { LearningState, Rating } from './types';

export const REVIEW_STEPS = [1, 2, 4, 7, 14, 30, 60, 120];
export const SUCCESSES_TO_CLEAR_DIFFICULT = 3;

export function initialLearningState(): LearningState {
  return {
    status: 'new',
    difficult: false,
    level: 0,
    intervalDays: 0,
    reps: 0,
    lapses: 0,
    hardCount: 0,
    hardStreak: 0,
    successStreak: 0,
  };
}

export interface RateOptions {
  today: string;
  now: number;
  /** the item was already rated "hard" earlier today – a later success must not jump ahead */
  retryToday?: boolean;
  /** cap for the review gap in days */
  maxIntervalDays?: number;
}

export function intervalFor(level: number, difficult: boolean, maxIntervalDays = Infinity): number {
  const base = REVIEW_STEPS[Math.min(level, REVIEW_STEPS.length - 1)];
  const days = difficult ? Math.max(1, Math.round(base / 2)) : base;
  return Math.max(1, Math.min(days, maxIntervalDays));
}

export function applyRating(state: LearningState, rating: Rating, opts: RateOptions): LearningState {
  const { today, now } = opts;
  const s: LearningState = { ...state };
  s.firstSeenAt ??= now;
  s.firstLearnedAt ??= now;
  s.lastReviewedAt = now;
  s.reps += 1;

  if (rating === 'mastered') {
    s.status = 'mastered';
    s.masteredAt = now;
    s.nextReviewDate = undefined;
    s.hardStreak = 0;
    return s;
  }

  s.status = 'learning';

  if (rating === 'hard') {
    s.difficult = true;
    s.hardCount += 1;
    s.hardStreak += 1;
    s.successStreak = 0;
    if (state.status === 'learning' && state.level > 0) s.lapses += 1;
    s.level = 0;
    s.intervalDays = 1;
    s.nextReviewDate = addDays(today, 1);
    return s;
  }

  // good
  s.hardStreak = 0;
  s.successStreak += 1;
  if (opts.retryToday) {
    // recalled after failing earlier today: keep it for tomorrow, don't advance yet
    s.level = 0;
    s.intervalDays = 1;
    s.nextReviewDate = addDays(today, 1);
    return s;
  }
  if (s.difficult && s.successStreak >= SUCCESSES_TO_CLEAR_DIFFICULT) s.difficult = false;
  // first successful recall of a brand-new item stays at level 0 (= 1 day)
  s.level = state.status === 'new' || state.reps === 0 ? 0 : state.level + 1;
  s.intervalDays = intervalFor(s.level, s.difficult, opts.maxIntervalDays);
  s.nextReviewDate = addDays(today, s.intervalDays);
  return s;
}

/** Marks an item as difficult without a quiz (e.g. button on the intro card). */
export function markDifficult(state: LearningState, opts: RateOptions): LearningState {
  return applyRating(state, 'hard', opts);
}

/** Brings a mastered item back into the regular learning stock, due today. */
export function unmaster(state: LearningState, today: string): LearningState {
  return {
    ...state,
    status: 'learning',
    masteredAt: undefined,
    level: 0,
    intervalDays: 0,
    successStreak: 0,
    nextReviewDate: today,
  };
}

/** Puts an item back to "new" – e.g. to re-learn it from scratch. Keeps counters as history. */
export function resetToNew(state: LearningState): LearningState {
  return { ...state, status: 'new', masteredAt: undefined, level: 0, intervalDays: 0, nextReviewDate: undefined, successStreak: 0, hardStreak: 0 };
}

export function isDue(state: LearningState, today: string): boolean {
  return state.status === 'learning' && !!state.nextReviewDate && state.nextReviewDate <= today;
}
