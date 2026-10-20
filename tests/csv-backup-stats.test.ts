import { describe, expect, it } from 'vitest';
import { createBackup, parseBackup, planMerge } from '../src/domain/backup';
import { buildPreview, exportCsv, parseCsv } from '../src/domain/csv';
import { findDuplicates, normalizeKey } from '../src/domain/normalize';
import { buildQuestion, checkTyped, chooseQuizType } from '../src/domain/quiz';
import { computeStats, computeStreak } from '../src/domain/stats';
import { DEFAULT_SETTINGS } from '../src/domain/types';
import { makeItem } from './helpers';

describe('duplicate detection', () => {
  it('ignores case, extra spaces, leading "to" and trailing punctuation', () => {
    expect(normalizeKey('  To   Figure OUT ')).toBe('figure out');
    expect(normalizeKey('It slipped my mind.')).toBe(normalizeKey('it slipped my mind'));
    expect(normalizeKey('don’t worry')).toBe("don't worry");
    const items = [makeItem({ english: 'to figure out' }), makeItem({ english: 'to work out (sport)' })];
    expect(findDuplicates('Figure out', items)[0].exact).toBe(true);
    expect(findDuplicates('work out', items)[0].exact).toBe(false);
  });
});

describe('CSV import', () => {
  const csv = `Englisch;Deutsch;Beispielsatz;Kategorie
to negotiate;verhandeln;We need to negotiate a better price.;Verb
to improve;verbessern;I want to improve my English.;Verb
reliable;zuverlässig;She is very reliable.;Adjektiv
to keep in touch;in Kontakt bleiben;We keep in touch regularly.;Redewendung
;ohne Englisch;;
To Improve;nochmal;;Verb
to figure out;herausfinden;;Verb`;

  it('detects delimiter, header and columns', () => {
    const p = parseCsv(csv);
    expect(p.delimiter).toBe(';');
    expect(p.hasHeader).toBe(true);
    expect(p.mapping).toEqual(['english', 'german', 'example', 'pos']);
    expect(p.rows).toHaveLength(7);
  });

  it('flags incomplete rows, duplicates in file and existing entries', () => {
    const existing = [makeItem({ english: 'to figure out', status: 'mastered' })];
    const p = parseCsv(csv);
    const rows = buildPreview(p, p.mapping, existing);
    expect(rows.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'incomplete', 'duplicate-in-file', 'duplicate']);
    expect(rows[2].pos).toBe('adjective');
    expect(rows[3].pos).toBe('phrase');
    expect(rows[6].duplicateOf?.status).toBe('mastered');
  });

  it('handles comma separated files with quotes and without header', () => {
    const p = parseCsv('"to make sure","sicherstellen, dass"\nreliable,zuverlässig');
    expect(p.hasHeader).toBe(false);
    const rows = buildPreview(p, p.mapping, []);
    expect(rows[0].german).toBe('sicherstellen, dass');
    expect(rows.every((r) => r.status === 'ok')).toBe(true);
  });

  it('reports an empty file', () => {
    expect(parseCsv('').errors[0]).toMatch(/keine Daten/);
  });

  it('exports a CSV that can be imported again', () => {
    const items = [makeItem({ english: 'to say "hi"', german: 'hallo; sagen' })];
    const p = parseCsv(exportCsv(items));
    const rows = buildPreview(p, p.mapping, []);
    expect(rows[0].english).toBe('to say "hi"');
    expect(rows[0].german).toBe('hallo; sagen');
  });
});

describe('backup', () => {
  it('round-trips and never contains the API key', () => {
    const items = [makeItem({ status: 'mastered', masteredAt: 5 }), makeItem({ source: 'custom', id: 'c1' })];
    const b = createBackup(items, [], [{ id: 1, itemId: 'c1', ts: 1, date: '2026-01-01', kind: 'quiz', rating: 'good' }], { ...DEFAULT_SETTINGS, anthropicApiKey: 'sk-secret' });
    const text = JSON.stringify(b);
    expect(text).not.toContain('sk-secret');
    const parsed = parseBackup(text);
    expect(parsed.items).toEqual(items);
    expect(parsed.logs).toHaveLength(1);
  });

  it('rejects foreign files', () => {
    expect(() => parseBackup('{"a":1}')).toThrow(/keine Sicherung/);
    expect(() => parseBackup('not json')).toThrow(/JSON/);
  });

  it('merge keeps newer local progress, adds new entries and skips duplicates', () => {
    const local = [makeItem({ id: 'a', updatedAt: 100, status: 'mastered' }), makeItem({ id: 'b', updatedAt: 10 }), makeItem({ id: 'own', source: 'custom', english: 'to haggle' })];
    const incoming = [
      { ...local[0], updatedAt: 50, status: 'learning' as const },
      { ...local[1], updatedAt: 20, status: 'learning' as const },
      makeItem({ id: 'x', source: 'custom', english: 'Haggle' }),
      makeItem({ id: 'y', source: 'custom', english: 'to bargain' }),
    ];
    const b = createBackup(incoming, [], [], DEFAULT_SETTINGS);
    const m = planMerge(local, [], [], parseBackup(JSON.stringify(b)));
    expect(m.unchanged).toBe(1);
    expect(m.update.map((i) => i.id)).toEqual(['b']);
    expect(m.add.map((i) => i.id)).toEqual(['y']);
    expect(m.skippedDuplicates.map((i) => i.id)).toEqual(['x']);
  });
});

describe('quiz', () => {
  it('builds the three question types', () => {
    const item = makeItem({ english: 'to figure out', german: 'herausfinden', example: 'I finally figured out how it works.', cloze: 'figured out' });
    expect(buildQuestion(item, 'de-en').prompt).toBe('herausfinden');
    expect(buildQuestion(item, 'en-de').prompt).toBe('to figure out');
    const c = buildQuestion(item, 'cloze');
    expect(c.prompt).not.toContain('figured out');
    expect(c.prompt).toContain('___');
    expect(c.answer).toBe('figured out');
  });

  it('chooses deterministically and falls back if cloze is impossible', () => {
    const item = makeItem({ example: undefined, cloze: undefined });
    for (let i = 0; i < 10; i++) expect(chooseQuizType(item, ['cloze'], String(i))).toBe('de-en');
    const full = makeItem();
    expect(chooseQuizType(full, DEFAULT_SETTINGS.quizTypes, 'x')).toBe(chooseQuizType(full, DEFAULT_SETTINGS.quizTypes, 'x'));
  });

  it('checks typed answers leniently', () => {
    expect(checkTyped('figure out', 'to figure out')).toBe('match');
    expect(checkTyped('verstehen', 'herausfinden, verstehen')).toBe('match');
    expect(checkTyped('herausfindn', 'herausfinden, verstehen')).toBe('close');
    expect(checkTyped('laufen', 'herausfinden')).toBe('different');
  });
});

describe('stats', () => {
  it('distinguishes seen, learned and mastered', () => {
    const items = [
      makeItem({ firstSeenAt: 1 }), // seen only
      makeItem({ firstSeenAt: 1, firstLearnedAt: 1, status: 'learning', pos: 'phrase' }),
      makeItem({ firstSeenAt: 1, firstLearnedAt: 1, status: 'mastered', masteredAt: 1 }),
      makeItem({ status: 'learning', difficult: true, firstLearnedAt: 1, source: 'custom', id: 'c', nextReviewDate: '2000-01-01' }),
      makeItem(),
    ];
    const s = computeStats(items, [], '2026-03-10');
    expect(s.seen).toBe(3);
    expect(s.learned).toBe(3);
    expect(s.mastered).toBe(1);
    expect(s.inReview).toBe(2);
    expect(s.difficult).toBe(1);
    expect(s.dueToday).toBe(1);
    expect(s.verbsLearned).toBe(2);
    expect(s.phrasesLearned).toBe(1);
    expect(s.customTotal).toBe(1);
  });

  it('computes streaks', () => {
    const days = new Set(['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-01']);
    expect(computeStreak(days, '2026-03-10')).toEqual({ current: 3, longest: 3 });
    expect(computeStreak(days, '2026-03-12').current).toBe(0);
  });
});

describe('daily summary', () => {
  it('counts today\'s new, known, hard and mastered words and all words in review', async () => {
    const { dailySummary } = await import('../src/domain/stats');
    const today = '2026-03-10';
    const ts = new Date(2026, 2, 10, 9).getTime();
    const a = makeItem({ id: 'a', status: 'learning', firstLearnedAt: ts, nextReviewDate: '2026-03-11' });
    const b = makeItem({ id: 'b', status: 'learning', nextReviewDate: '2026-03-10' });
    const c = makeItem({ id: 'c', status: 'mastered' });
    const d = makeItem({ id: 'd', status: 'learning', nextReviewDate: '2026-03-12' });
    const logs = [
      { itemId: 'a', ts, date: today, kind: 'quiz' as const, rating: 'good' as const },
      { itemId: 'b', ts, date: today, kind: 'quiz' as const, rating: 'hard' as const },
      { itemId: 'b', ts, date: today, kind: 'quiz' as const, rating: 'good' as const },
      { itemId: 'c', ts, date: today, kind: 'quiz' as const, rating: 'mastered' as const },
      { itemId: 'd', ts, date: '2026-03-09', kind: 'quiz' as const, rating: 'good' as const },
    ];
    expect(dailySummary([a, b, c, d], logs, today)).toEqual({ newLearned: 1, known: 1, hard: 1, mastered: 1, inReview: 3, dueNow: 1 });
  });
});
