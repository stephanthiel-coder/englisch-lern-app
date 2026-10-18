// Builds a question for an item. The question type is chosen deterministically from the
// item id, the date and the number of repetitions, so a reload shows the same question.

import type { Item, QuizType } from './types';

export interface Question {
  type: QuizType;
  /** large prompt text */
  prompt: string;
  /** smaller helper line under the prompt */
  hint?: string;
  instruction: string;
  /** expected answer (for the optional typed-answer check) */
  answer: string;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function canCloze(item: Item): boolean {
  return !!item.example && !!item.cloze && item.example.includes(item.cloze);
}

export function availableTypes(item: Item, enabled: QuizType[]): QuizType[] {
  const types = enabled.filter((t) => t !== 'cloze' || canCloze(item));
  return types.length ? types : ['de-en'];
}

export function chooseQuizType(item: Item, enabled: QuizType[], salt: string): QuizType {
  const types = availableTypes(item, enabled);
  return types[hashString(`${item.id}|${salt}|${item.reps}`) % types.length];
}

export function buildQuestion(item: Item, type: QuizType): Question {
  switch (type) {
    case 'en-de':
      return {
        type,
        prompt: item.english,
        hint: item.example,
        instruction: 'Was bedeutet das auf Deutsch?',
        answer: item.german,
      };
    case 'cloze': {
      const gap = '_'.repeat(Math.max(5, Math.min(12, item.cloze!.length)));
      return {
        type,
        prompt: item.example!.replace(item.cloze!, gap),
        hint: item.exampleDe,
        instruction: 'Ergänze die Lücke.',
        answer: item.cloze!,
      };
    }
    case 'de-en':
    default:
      return {
        type: 'de-en',
        prompt: item.german,
        hint: undefined,
        instruction: 'Wie sagt man das auf Englisch?',
        answer: item.english,
      };
  }
}

/** Lenient comparison of a typed answer with the expected one. */
export function checkTyped(typed: string, expected: string): 'match' | 'close' | 'different' {
  const norm = (s: string) =>
    s.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\(.*?\)/g, '').replace(/[.!?,;:]/g, '').replace(/\s+/g, ' ').trim().replace(/^to /, '');
  const t = norm(typed);
  if (!t) return 'different';
  const options = expected.split(/[,/;]| – /).map(norm).filter(Boolean);
  if (options.includes(t) || norm(expected) === t) return 'match';
  if (options.some((o) => levenshtein(o, t) <= Math.max(1, Math.floor(o.length / 6)))) return 'close';
  return 'different';
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Finds the English word in the example sentence for the gap-fill exercise (simple heuristic). */
export function guessCloze(english: string, example: string): string | undefined {
  if (!example) return undefined;
  const core = english.trim().replace(/^to /i, '').replace(/[.!?]+$/, '');
  const idx = example.toLowerCase().indexOf(core.toLowerCase());
  if (idx >= 0) return example.slice(idx, idx + core.length);
  // first word with common inflections (-s, -ed, -ing)
  const first = core.split(' ')[0].toLowerCase();
  if (first.length < 3) return undefined;
  const stem = first.replace(/e$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = example.match(new RegExp(`\\b${stem}\\w*`, 'i'));
  return m?.[0];
}
