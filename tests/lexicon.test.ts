import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildIndex, normalizeGerman, searchLexicon, type LexiconData } from '../src/services/lexicon';
import { makeItem } from './helpers';

const data = JSON.parse(readFileSync(new URL('../public/data/lexicon.json', import.meta.url), 'utf8')) as LexiconData;
const index = buildIndex(data);

describe('offline lexicon', () => {
  it('is large and well-formed', () => {
    expect(data.entries.length).toBeGreaterThan(20000);
    for (const [en, pos, de, ex, , cloze] of data.entries) {
      expect(en && pos && de).toBeTruthy();
      if (cloze) expect(ex).toContain(cloze);
    }
  });

  it('finds English words, inflected forms and phrases with meaning and example', () => {
    const neg = searchLexicon(index, 'negotiate', [])[0];
    expect(neg.german).toContain('verhandeln');
    expect(neg.example).toBeTruthy();
    expect(neg.exampleDe).toBeTruthy();
    expect(searchLexicon(index, 'negotiated', []).map((s) => s.english)).toContain('to negotiate');
    expect(searchLexicon(index, 'keep in touch', [])[0].german).toContain('Verbindung');
    expect(searchLexicon(index, 'To  Figure out', [])[0].english).toBe('to figure out');
  });

  it('finds English words from a German word', () => {
    const r = searchLexicon(index, 'verhandeln', []);
    expect(r.map((s) => s.english)).toContain('to negotiate');
    expect(r[0].matched).toBe('de');
    expect(searchLexicon(index, 'Regenschirm', []).map((s) => s.english)).toContain('umbrella');
    expect(searchLexicon(index, 'zuverlässig', []).map((s) => s.english)).toContain('reliable');
  });

  it('prefers entries already in the app and marks them', () => {
    const own = makeItem({ english: 'to negotiate', german: 'verhandeln', id: 'seed-neg' });
    const r = searchLexicon(index, 'verhandeln', [own]);
    expect(r[0].existingId).toBe('seed-neg');
    expect(r.filter((s) => s.english === 'to negotiate' && s.pos === own.pos)).toHaveLength(1);
  });

  it('normalizes German meanings', () => {
    expect(normalizeGerman('sich etw. merken')).toBe('merken');
    expect(normalizeGerman('der Termin')).toBe('termin');
  });
});
