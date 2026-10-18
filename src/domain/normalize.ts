import type { Item } from './types';

/**
 * Normalized form of an English entry for duplicate detection:
 * case-insensitive, collapsed whitespace, unified apostrophes,
 * without leading "to " and without trailing punctuation.
 * "To  Figure Out " and "figure out" yield the same key.
 */
export function normalizeKey(english: string): string {
  return english
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^to /, '')
    .replace(/[.!?,;:…]+$/g, '')
    .replace(/\s*\((.*?)\)\s*/g, ' ($1) ')
    .trim();
}

/** Key without bracketed sense hints – "work out (sport)" → "work out" */
export function baseKey(english: string): string {
  return normalizeKey(english).replace(/\s*\(.*?\)\s*/g, ' ').trim();
}

export interface DuplicateMatch {
  item: Item;
  exact: boolean;
}

/** Finds existing items that likely describe the same English word or phrase. */
export function findDuplicates(english: string, items: Item[], ignoreId?: string): DuplicateMatch[] {
  const key = normalizeKey(english);
  const base = baseKey(english);
  if (!key) return [];
  const result: DuplicateMatch[] = [];
  for (const item of items) {
    if (item.id === ignoreId) continue;
    if (item.key === key) result.push({ item, exact: true });
    else if (baseKey(item.english) === base) result.push({ item, exact: false });
  }
  return result.sort((a, b) => Number(b.exact) - Number(a.exact));
}
