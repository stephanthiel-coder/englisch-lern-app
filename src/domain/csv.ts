// CSV import (with preview, column detection, validation and duplicate check) and export.

import Papa from 'papaparse';
import { findDuplicates, normalizeKey } from './normalize';
import { POS_LABELS, STATUS_LABELS, type Item, type Pos } from './types';

export type CsvField = 'english' | 'german' | 'example' | 'exampleDe' | 'pos' | 'personalNote' | 'ignore';

export const CSV_FIELD_LABELS: Record<CsvField, string> = {
  english: 'Englisch',
  german: 'Deutsch',
  example: 'Beispielsatz',
  exampleDe: 'Übersetzung Beispielsatz',
  pos: 'Kategorie',
  personalNote: 'Notiz',
  ignore: '– ignorieren –',
};

const HEADER_ALIASES: Record<Exclude<CsvField, 'ignore'>, string[]> = {
  english: ['englisch', 'english', 'en', 'wort', 'word', 'ausdruck', 'term', 'vokabel'],
  german: ['deutsch', 'german', 'de', 'bedeutung', 'meaning', 'übersetzung', 'translation'],
  example: ['beispielsatz', 'beispiel', 'example', 'example sentence', 'satz', 'sentence'],
  exampleDe: ['übersetzung beispielsatz', 'beispielsatz deutsch', 'beispiel deutsch', 'satz deutsch', 'example translation', 'example de', 'übersetzung des beispielsatzes'],
  pos: ['kategorie', 'category', 'wortart', 'pos', 'type', 'typ', 'part of speech'],
  personalNote: ['notiz', 'note', 'notes', 'kommentar', 'comment', 'anmerkung'],
};

const POS_ALIASES: Record<string, Pos> = {
  verb: 'verb', verben: 'verb',
  'phrasal verb': 'phrasal_verb', phrasal_verb: 'phrasal_verb',
  substantiv: 'noun', nomen: 'noun', noun: 'noun', hauptwort: 'noun',
  adjektiv: 'adjective', adjective: 'adjective', eigenschaftswort: 'adjective',
  adverb: 'adverb',
  redewendung: 'phrase', phrase: 'phrase', ausdruck: 'phrase', idiom: 'phrase', redensart: 'phrase', wendung: 'phrase',
  kollokation: 'collocation', wortkombination: 'collocation', collocation: 'collocation',
  sonstiges: 'other', other: 'other', andere: 'other',
};

export function parsePos(value: string | undefined): Pos | null {
  if (!value || !value.trim()) return 'other';
  return POS_ALIASES[value.trim().toLowerCase()] ?? null;
}

export function guessField(header: string, index: number, taken: Set<CsvField>): CsvField {
  const h = header.trim().toLowerCase();
  // most specific first (exampleDe before german/example, which share words)
  const order: Exclude<CsvField, 'ignore'>[] = ['exampleDe', 'english', 'german', 'example', 'pos', 'personalNote'];
  for (const f of order) if (!taken.has(f) && HEADER_ALIASES[f].includes(h)) return f;
  return index === 0 && !taken.has('english') ? 'english' : index === 1 && !taken.has('german') ? 'german' : 'ignore';
}

export interface ParsedCsv {
  headers: string[];
  rows: string[][];
  hasHeader: boolean;
  mapping: CsvField[];
  delimiter: string;
  errors: string[];
}

function looksLikeHeader(row: string[]): boolean {
  const all = Object.values(HEADER_ALIASES).flat();
  return row.some((c) => all.includes(c.trim().toLowerCase()));
}

export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^﻿/, '');
  const result = Papa.parse<string[]>(clean, { skipEmptyLines: 'greedy', delimitersToGuess: [';', ',', '\t', '|'] });
  const errors = result.errors.slice(0, 5).map((e) => `Zeile ${(e.row ?? 0) + 1}: ${e.message}`);
  const data = (result.data as string[][]).filter((r) => r.some((c) => c && c.trim()));
  if (!data.length) return { headers: [], rows: [], hasHeader: false, mapping: [], delimiter: result.meta.delimiter, errors: ['Die Datei enthält keine Daten.'] };
  const hasHeader = looksLikeHeader(data[0]);
  const width = Math.max(...data.map((r) => r.length));
  const headers = hasHeader ? data[0].map((h) => h.trim()) : Array.from({ length: width }, (_, i) => `Spalte ${i + 1}`);
  const taken = new Set<CsvField>();
  const mapping = headers.map((h, i) => {
    const f = guessField(h, i, taken);
    if (f !== 'ignore') taken.add(f);
    return f;
  });
  return { headers, rows: hasHeader ? data.slice(1) : data, hasHeader, mapping, delimiter: result.meta.delimiter, errors };
}

export type RowStatus = 'ok' | 'incomplete' | 'duplicate' | 'duplicate-in-file';

export interface PreviewRow {
  line: number;
  english: string;
  german: string;
  example?: string;
  exampleDe?: string;
  pos: Pos;
  personalNote?: string;
  status: RowStatus;
  message?: string;
  duplicateOf?: Item;
}

export function buildPreview(parsed: ParsedCsv, mapping: CsvField[], existing: Item[]): PreviewRow[] {
  const seen = new Map<string, number>();
  return parsed.rows.map((row, idx) => {
    const get = (f: CsvField) => {
      const i = mapping.indexOf(f);
      return i >= 0 ? (row[i] ?? '').trim() : '';
    };
    const line = idx + (parsed.hasHeader ? 2 : 1);
    const english = get('english');
    const german = get('german');
    const posRaw = get('pos');
    const parsedPos = parsePos(posRaw);
    const base: PreviewRow = {
      line,
      english,
      german,
      example: get('example') || undefined,
      exampleDe: get('exampleDe') || undefined,
      pos: parsedPos ?? 'other',
      personalNote: get('personalNote') || undefined,
      status: 'ok',
    };
    if (!english || !german) {
      return { ...base, status: 'incomplete', message: !english ? 'Englisch fehlt' : 'Deutsch fehlt' };
    }
    const key = normalizeKey(english);
    if (seen.has(key)) return { ...base, status: 'duplicate-in-file', message: `Doppelt in der Datei (Zeile ${seen.get(key)})` };
    seen.set(key, line);
    const dup = findDuplicates(english, existing).find((d) => d.exact);
    if (dup) return { ...base, status: 'duplicate', duplicateOf: dup.item, message: `Bereits vorhanden: „${dup.item.english}“ (${STATUS_LABELS[dup.item.status]})` };
    if (parsedPos === null) return { ...base, message: `Unbekannte Kategorie „${posRaw}“ → Sonstiges` };
    return base;
  });
}

function csvCell(v: string | undefined): string {
  const s = v ?? '';
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Semicolon-separated with BOM, so Excel (German locale) opens it correctly. */
export function exportCsv(items: Item[]): string {
  const header = ['Englisch', 'Deutsch', 'Beispielsatz', 'Übersetzung Beispielsatz', 'Kategorie', 'Status', 'Schwierig', 'Quelle', 'Notiz'];
  const lines = items.map((i) =>
    [i.english, i.german, i.example, i.exampleDe, POS_LABELS[i.pos], STATUS_LABELS[i.status], i.difficult ? 'ja' : 'nein', i.source === 'custom' ? 'eigene' : 'App', i.personalNote]
      .map(csvCell)
      .join(';'),
  );
  return '﻿' + [header.join(';'), ...lines].join('\r\n');
}
