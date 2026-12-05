// Statistics computed from stored data only.
//   Gesehen  = item was shown at least once (firstSeenAt)
//   Gelernt  = item was actively worked on in a session (firstLearnedAt)
//   Sicher   = user explicitly marked it as mastered (status === 'mastered')

import { addDays, dateKey, diffDays, weekStart } from './dates';
import { isPhrase, isVerb, type CefrLevel, type Item, type ReviewLog } from './types';

export interface Stats {
  total: number;
  seen: number;
  learned: number;
  mastered: number;
  inReview: number;
  difficult: number;
  dueToday: number;
  newRemaining: number;
  verbsLearned: number;
  phrasesLearned: number;
  customTotal: number;
  customLearned: number;
  streak: number;
  longestStreak: number;
  todayMinutes: number;
  avgMinutesLast7: number;
  reviewsTotal: number;
  weekly: { week: string; learned: number; mastered: number }[];
  daily: { date: string; minutes: number; reviews: number }[];
  growth: { week: string; learned: number; mastered: number }[];
  levels: { level: CefrLevel; total: number; learned: number; mastered: number }[];
}

const isLearned = (i: Item) => i.firstLearnedAt != null || i.status === 'learning';

export function computeStreak(activeDays: Set<string>, today: string): { current: number; longest: number } {
  // current streak: today counts if active; if today not yet active, the streak from yesterday still holds
  let current = 0;
  let day = activeDays.has(today) ? today : addDays(today, -1);
  while (activeDays.has(day)) {
    current++;
    day = addDays(day, -1);
  }
  const sorted = [...activeDays].sort();
  let longest = 0;
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run = i > 0 && diffDays(sorted[i - 1], sorted[i]) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  return { current, longest };
}

export function computeStats(items: Item[], logs: ReviewLog[], today: string, weeks = 12): Stats {
  const learnedItems = items.filter(isLearned);
  const activeDays = new Set(logs.filter((l) => l.kind !== 'manual').map((l) => l.date));
  const { current, longest } = computeStreak(activeDays, today);

  const minutesByDay = new Map<string, number>();
  const reviewsByDay = new Map<string, number>();
  for (const l of logs) {
    minutesByDay.set(l.date, (minutesByDay.get(l.date) ?? 0) + (l.durationMs ?? 0) / 60000);
    if (l.kind !== 'manual') reviewsByDay.set(l.date, (reviewsByDay.get(l.date) ?? 0) + 1);
  }
  const daily = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(today, i - 13);
    return { date, minutes: Math.round(minutesByDay.get(date) ?? 0), reviews: reviewsByDay.get(date) ?? 0 };
  });
  const last7 = daily.slice(-7);

  const thisWeek = weekStart(today);
  const weekKeys = Array.from({ length: weeks }, (_, i) => addDays(thisWeek, (i - weeks + 1) * 7));
  const weekly = weekKeys.map((week) => ({
    week,
    learned: items.filter((i) => i.firstLearnedAt != null && weekStart(dateKey(i.firstLearnedAt)) === week).length,
    mastered: items.filter((i) => i.status === 'mastered' && i.masteredAt != null && weekStart(dateKey(i.masteredAt)) === week).length,
  }));
  const growth = weekKeys.map((week) => {
    const end = addDays(week, 6);
    return {
      week,
      learned: items.filter((i) => i.firstLearnedAt != null && dateKey(i.firstLearnedAt) <= end).length,
      mastered: items.filter((i) => i.status === 'mastered' && i.masteredAt != null && dateKey(i.masteredAt) <= end).length,
    };
  });

  return {
    total: items.length,
    seen: items.filter((i) => i.firstSeenAt != null).length,
    learned: learnedItems.length,
    mastered: items.filter((i) => i.status === 'mastered').length,
    inReview: items.filter((i) => i.status === 'learning').length,
    difficult: items.filter((i) => i.difficult && i.status !== 'mastered').length,
    dueToday: items.filter((i) => i.status === 'learning' && !!i.nextReviewDate && i.nextReviewDate <= today).length,
    newRemaining: items.filter((i) => i.status === 'new').length,
    verbsLearned: learnedItems.filter((i) => isVerb(i.pos)).length,
    phrasesLearned: learnedItems.filter((i) => isPhrase(i.pos)).length,
    customTotal: items.filter((i) => i.source === 'custom').length,
    customLearned: learnedItems.filter((i) => i.source === 'custom').length,
    streak: current,
    longestStreak: longest,
    todayMinutes: Math.round(minutesByDay.get(today) ?? 0),
    avgMinutesLast7: Math.round(last7.reduce((s, d) => s + d.minutes, 0) / 7),
    reviewsTotal: logs.filter((l) => l.kind === 'quiz' || l.kind === 'practice').length,
    weekly,
    daily,
    growth,
    levels: (['A1', 'A2', 'B1', 'B2'] as const).map((level) => {
      const of = items.filter((i) => i.cefr === level);
      return { level, total: of.length, learned: of.filter(isLearned).length, mastered: of.filter((i) => i.status === 'mastered').length };
    }),
  };
}

export interface DailySummary {
  /** new words worked on today for the first time */
  newLearned: number;
  /** quiz answers "gewusst" (distinct words) – they stay in review */
  known: number;
  /** words rated "fällt mir schwer" today (distinct) */
  hard: number;
  /** words marked "kann ich sicher" today (distinct) */
  mastered: number;
  /** all words currently in review (gewusst or difficult, not yet mastered) */
  inReview: number;
  /** of those: due today or earlier */
  dueNow: number;
}

/** Today's evaluation for the home screen, computed from the stored learning history. */
export function dailySummary(items: Item[], logs: ReviewLog[], today: string): DailySummary {
  const todays = logs.filter((l) => l.date === today);
  const distinct = (pred: (l: ReviewLog) => boolean) => new Set(todays.filter(pred).map((l) => l.itemId)).size;
  const masteredIds = new Set(todays.filter((l) => l.rating === 'mastered').map((l) => l.itemId));
  const hardIds = new Set(todays.filter((l) => l.rating === 'hard').map((l) => l.itemId));
  return {
    newLearned: items.filter((i) => i.firstLearnedAt != null && dateKey(i.firstLearnedAt) === today).length,
    known: distinct((l) => l.rating === 'good' && !masteredIds.has(l.itemId) && !hardIds.has(l.itemId)),
    hard: [...hardIds].filter((id) => !masteredIds.has(id)).length,
    mastered: masteredIds.size,
    inReview: items.filter((i) => i.status === 'learning').length,
    dueNow: items.filter((i) => i.status === 'learning' && !!i.nextReviewDate && i.nextReviewDate <= today).length,
  };
}
