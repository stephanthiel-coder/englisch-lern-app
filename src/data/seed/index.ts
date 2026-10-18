// Built-in vocabulary and the deterministic learning path.
//
// The path interleaves the categories in a fixed ratio per 25 items, so each learning
// day gets a practical mix: many verbs, conversation phrases, collocations, nouns and
// adjectives/adverbs. Within each category the files are already ordered by priority.

import type { ItemContent } from '../../domain/types';
import adjectivesAdverbs from './adjectives_adverbs.json';
import collocations from './collocations.json';
import nouns from './nouns.json';
import phrasalVerbs from './phrasal_verbs.json';
import phrases from './phrases.json';
import verbs from './verbs.json';

export interface SeedEntry extends ItemContent {
  id: string;
}

/** Bump when seed content changes, so existing databases pick up corrections. */
export const SEED_VERSION = 1;

/** Items per category in every block of 25. */
const MIX: { list: SeedEntry[]; perBlock: number }[] = [
  { list: verbs as SeedEntry[], perBlock: 7 },
  { list: phrases as SeedEntry[], perBlock: 5 },
  { list: phrasalVerbs as SeedEntry[], perBlock: 3 },
  { list: nouns as SeedEntry[], perBlock: 4 },
  { list: adjectivesAdverbs as SeedEntry[], perBlock: 3 },
  { list: collocations as SeedEntry[], perBlock: 3 },
];

/**
 * Smooth weighted round-robin: in every block each category contributes its share,
 * spread out instead of in clumps. Exhausted categories are skipped.
 */
export function buildLearningPath(mix = MIX): SeedEntry[] {
  const cursors = mix.map(() => 0);
  const credit = mix.map(() => 0);
  const total = mix.reduce((s, m) => s + m.perBlock, 0);
  const out: SeedEntry[] = [];
  const seen = new Set<string>();
  const remaining = () => mix.some((m, i) => cursors[i] < m.list.length);
  while (remaining()) {
    let best = -1;
    for (let i = 0; i < mix.length; i++) {
      if (cursors[i] >= mix[i].list.length) continue;
      credit[i] += mix[i].perBlock;
      if (best < 0 || credit[i] > credit[best]) best = i;
    }
    credit[best] -= total;
    const entry = mix[best].list[cursors[best]++];
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      out.push(entry);
    }
  }
  return out;
}

export const SEED_PATH: SeedEntry[] = buildLearningPath();
