// Offline English–German lookup for adding own entries: type one English OR German word and
// get meaning, part of speech and an example sentence. Data: public/data/lexicon.json, built by
// tools/build_lexicon.py from open sources (no AI). Entries already in the app (curated and B1/B2)
// are searched first because they are of higher quality.

import { normalizeKey } from '../domain/normalize';
import type { Item, ItemContent, Pos } from '../domain/types';

/** [english, pos, german, example, exampleDe, cloze] – empty strings for missing fields */
export type LexiconRow = [string, string, string, string, string, string];

export interface LexiconData {
  version: number;
  entries: LexiconRow[];
}

export interface Suggestion extends ItemContent {
  /** existing app entry (then adding it again would be a duplicate) */
  existingId?: string;
  matched: 'en' | 'de';
}

export interface LexiconIndex {
  rows: LexiconRow[];
  en: Map<string, number[]>;
  /** full German meaning → rows */
  dePhrase: Map<string, number[]>;
  /** single German word → rows */
  deWord: Map<string, number[]>;
}

const POS_VALUES: Pos[] = ['verb', 'phrasal_verb', 'noun', 'adjective', 'adverb', 'phrase', 'collocation', 'other'];

/** "sich etw. merken" / "der Termin" → "merken" / "termin" (lower case, no placeholders/articles) */
export function normalizeGerman(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(.*?\)|<.*?>|\[.*?\]/g, ' ')
    .replace(/\b(jdn|jdm|jds|etw)\.?/g, ' ')
    .replace(/^(sich|der|die|das|ein|eine|einen)\s+/, '')
    .replace(/\s+(sich)\s+/g, ' ')
    .replace(/[.!?…:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function meanings(german: string): string[] {
  return german.split(/\s*[,;]\s*/).map(normalizeGerman).filter(Boolean);
}

function push(map: Map<string, number[]>, key: string, i: number) {
  const list = map.get(key);
  if (!list) map.set(key, [i]);
  else if (list[list.length - 1] !== i) list.push(i);
}

export function buildIndex(data: LexiconData): LexiconIndex {
  const idx: LexiconIndex = { rows: data.entries, en: new Map(), dePhrase: new Map(), deWord: new Map() };
  data.entries.forEach((row, i) => {
    push(idx.en, normalizeKey(row[0]), i);
    for (const m of meanings(row[2])) {
      push(idx.dePhrase, m, i);
      for (const w of m.split(' ')) if (w.length >= 3) push(idx.deWord, w, i);
    }
  });
  return idx;
}

function fromRow(row: LexiconRow, matched: 'en' | 'de'): Suggestion {
  const [english, pos, german, example, exampleDe, cloze] = row;
  return {
    english,
    german,
    pos: POS_VALUES.includes(pos as Pos) ? (pos as Pos) : 'other',
    example: example || undefined,
    exampleDe: exampleDe || undefined,
    cloze: cloze && example.includes(cloze) ? cloze : undefined,
    matched,
  };
}

function fromItem(item: Item, matched: 'en' | 'de'): Suggestion {
  const { english, german, pos, example, exampleDe, cloze, usage, collocations, note, variant } = item;
  return { english, german, pos, example, exampleDe, cloze, usage, collocations, note, variant, existingId: item.id, matched };
}

/** Simple English base forms for inflected input ("went" stays, but "negotiated" → "negotiate"). */
function englishBaseForms(key: string): string[] {
  const out = [key];
  if (key.includes(' ')) return out;
  const rules: [RegExp, string][] = [
    [/ies$/, 'y'],
    [/ied$/, 'y'],
    [/es$/, ''],
    [/s$/, ''],
    [/ed$/, ''],
    [/ed$/, 'e'],
    [/ing$/, ''],
    [/ing$/, 'e'],
    [/([bdgklmnprt])\1(ed|ing)$/, '$1'],
  ];
  for (const [re, rep] of rules) if (re.test(key)) out.push(key.replace(re, rep));
  return out;
}

export function searchLexicon(index: LexiconIndex | null, query: string, items: Item[], limit = 8): Suggestion[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const enKey = normalizeKey(q);
  const deKey = normalizeGerman(q);
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const add = (s: Suggestion) => {
    const k = `${normalizeKey(s.english)}|${s.pos}`;
    if (seen.has(k) || out.length >= limit) return;
    seen.add(k);
    out.push(s);
  };

  // 1. entries already in the app – exact English or exact German meaning
  for (const it of items) if (it.key === enKey) add(fromItem(it, 'en'));
  for (const it of items) if (meanings(it.german).includes(deKey)) add(fromItem(it, 'de'));
  if (!index) return out;

  // 2. offline dictionary – English (with simple base forms), then German
  for (const k of englishBaseForms(enKey)) for (const i of index.en.get(k) ?? []) add(fromRow(index.rows[i], 'en'));
  for (const i of index.dePhrase.get(deKey) ?? []) add(fromRow(index.rows[i], 'de'));
  // 3. German single word inside a longer meaning ("Termin" → "Arzttermin" is not matched, "Termin vereinbaren" is)
  if (out.length < 3 && !deKey.includes(' ')) for (const i of (index.deWord.get(deKey) ?? []).slice(0, 10)) add(fromRow(index.rows[i], 'de'));
  return out;
}

let loading: Promise<LexiconIndex> | null = null;

/** Loads and indexes the dictionary once (cached by the service worker for offline use). */
export function loadLexicon(): Promise<LexiconIndex> {
  loading ??= fetch('./data/lexicon.json')
    .then((r) => {
      if (!r.ok) throw new Error(`Wörterbuch nicht verfügbar (${r.status})`);
      return r.json() as Promise<LexiconData>;
    })
    .then(buildIndex)
    .catch((e) => {
      loading = null; // allow a retry later
      throw e;
    });
  return loading;
}
