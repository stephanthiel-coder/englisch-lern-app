// Central data model. Seed content and the user's own entries share the same
// Item type, so both run through exactly the same learning logic.

export type Pos =
  | 'verb'
  | 'phrasal_verb'
  | 'noun'
  | 'adjective'
  | 'adverb'
  | 'phrase'
  | 'collocation'
  | 'other';

/** new = never actively learned, learning = in spaced repetition, mastered = user marked it as known */
export type Status = 'new' | 'learning' | 'mastered';

export type Source = 'seed' | 'custom';

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2';

/** Which new words the daily plan takes: the curated everyday path (then A1–B2), or one CEFR level. */
export type LevelFocus = 'path' | CefrLevel | 'B1B2';

export const LEVEL_OPTIONS: { value: LevelFocus; label: string; hint: string }[] = [
  { value: 'path', label: 'Alltag', hint: 'Alltagsenglisch: häufige Wörter, Verben und Redewendungen' },
  { value: 'A1', label: 'A1', hint: 'Einstieg: Grundwortschatz' },
  { value: 'A2', label: 'A2', hint: 'Grundlagen: einfache Alltagssituationen' },
  { value: 'B1', label: 'B1', hint: 'Mittelstufe: selbstständig im Alltag und auf Reisen' },
  { value: 'B2', label: 'B2', hint: 'Fortgeschritten: Beruf, Diskussionen, Nachrichten' },
];

export const PACE_OPTIONS = [10, 15, 25, 40];

export interface ItemContent {
  english: string;
  german: string;
  pos: Pos;
  example?: string;
  exampleDe?: string;
  /** exact substring of `example` that is blanked out in gap-fill questions */
  cloze?: string;
  usage?: string;
  collocations?: string[];
  note?: string;
  variant?: 'US' | 'UK';
}

export interface LearningState {
  status: Status;
  /** user marked as difficult (or failed recently); cleared after 3 successes in a row */
  difficult: boolean;
  /** index into REVIEW_STEPS – grows with each successful recall */
  level: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  /** total times rated "fällt mir schwer" */
  hardCount: number;
  /** consecutive "fällt mir schwer" ratings without a success in between */
  hardStreak: number;
  successStreak: number;
  firstSeenAt?: number;
  firstLearnedAt?: number;
  lastReviewedAt?: number;
  /** local date key (YYYY-MM-DD) on which the item is next due; undefined = not scheduled */
  nextReviewDate?: string;
  masteredAt?: number;
}

export interface Item extends ItemContent, LearningState {
  id: string;
  source: Source;
  /** normalized english, used for duplicate detection */
  key: string;
  /** position in the built-in learning path (seed items only) */
  pathIndex?: number;
  /** CEFR level (from the CEFR-J word list), if known */
  cefr?: CefrLevel;
  personalNote?: string;
  /** custom items: local date key from which the item may enter a daily plan; undefined = "für später" */
  queuedFrom?: string;
  /** user explicitly created this as a separate meaning of an existing word */
  distinctMeaning?: boolean;
  /** seed item whose content the user edited – later seed updates won't overwrite it */
  userEdited?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type Rating = 'hard' | 'good' | 'mastered';

export type CardKind = 'intro' | 'quiz';
export type QuizType = 'de-en' | 'en-de' | 'cloze';

export interface QueueEntry {
  itemId: string;
  kind: CardKind;
  /** how often this item was already put back into today's queue */
  retry?: number;
}

export interface DailyPlan {
  date: string; // YYYY-MM-DD, primary key
  createdAt: number;
  newIds: string[];
  customIds: string[];
  reviewIds: string[];
  /** remaining cards of today's session, persisted after every answer */
  queue: QueueEntry[];
  /** items whose step for today is finished */
  doneIds: string[];
  /** items that were rated "hard" at least once today */
  hardTodayIds: string[];
}

export interface ReviewLog {
  id?: number;
  itemId: string;
  ts: number;
  date: string;
  kind: CardKind | 'practice' | 'manual';
  quizType?: QuizType;
  rating: Rating | 'seen' | 'unmastered';
  /** active time spent on the card, capped */
  durationMs?: number;
}

export interface Settings {
  newPerDay: number;
  customPerDay: number;
  maxReviewsPerDay: number;
  quizTypes: QuizType[];
  levelFocus: LevelFocus;
  /** largest gap between two reviews – known words keep coming back until marked as mastered */
  maxIntervalDays: number;
  anthropicApiKey?: string;
  anthropicModel: string;
}

export const DEFAULT_SETTINGS: Settings = {
  newPerDay: 25,
  customPerDay: 5,
  maxReviewsPerDay: 150,
  quizTypes: ['de-en', 'en-de', 'cloze'],
  levelFocus: 'path',
  maxIntervalDays: 30,
  anthropicModel: 'claude-opus-5-5',
};

export const POS_LABELS: Record<Pos, string> = {
  verb: 'Verb',
  phrasal_verb: 'Phrasal Verb',
  noun: 'Substantiv',
  adjective: 'Adjektiv',
  adverb: 'Adverb',
  phrase: 'Redewendung',
  collocation: 'Wortkombination',
  other: 'Sonstiges',
};

export const STATUS_LABELS: Record<Status, string> = {
  new: 'Neu',
  learning: 'In Wiederholung',
  mastered: 'Sicher beherrscht',
};

export function isVerb(pos: Pos) {
  return pos === 'verb' || pos === 'phrasal_verb';
}

export function isPhrase(pos: Pos) {
  return pos === 'phrase' || pos === 'collocation';
}
