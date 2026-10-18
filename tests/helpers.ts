import { normalizeKey } from '../src/domain/normalize';
import { initialLearningState } from '../src/domain/srs';
import type { Item, Pos } from '../src/domain/types';

let n = 0;
export function makeItem(partial: Partial<Item> & { english?: string } = {}): Item {
  n++;
  const english = partial.english ?? `word${n}`;
  return {
    ...initialLearningState(),
    id: partial.id ?? `seed-${n}`,
    source: 'seed',
    english,
    german: `Wort${n}`,
    pos: 'verb' as Pos,
    example: `I like ${english} a lot.`,
    exampleDe: `Ich mag ${english} sehr.`,
    cloze: english,
    key: normalizeKey(english),
    pathIndex: n,
    createdAt: 1000 + n,
    updatedAt: 1000 + n,
    ...partial,
  };
}
