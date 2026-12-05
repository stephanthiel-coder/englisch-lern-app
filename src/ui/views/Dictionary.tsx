import { useDeferredValue, useMemo, useState } from 'react';
import { baseKey } from '../../domain/normalize';
import { isPhrase, type Item } from '../../domain/types';
import { PosTag, StatusBadge } from '../components';
import { navigate, useApp } from '../store';

type Filter = 'all' | 'new' | 'learning' | 'difficult' | 'mastered' | 'custom' | 'a1' | 'a2' | 'b1' | 'b2' | 'verb' | 'noun' | 'adjective' | 'phrase';

const FILTERS: { id: Filter; label: string; test: (i: Item) => boolean }[] = [
  { id: 'all', label: 'Alle', test: () => true },
  { id: 'new', label: 'Neu', test: (i) => i.status === 'new' },
  { id: 'learning', label: 'In Wiederholung', test: (i) => i.status === 'learning' },
  { id: 'difficult', label: 'Schwierig', test: (i) => i.difficult && i.status !== 'mastered' },
  { id: 'mastered', label: 'Sicher beherrscht', test: (i) => i.status === 'mastered' },
  { id: 'custom', label: 'Eigene', test: (i) => i.source === 'custom' },
  { id: 'a1', label: 'A1', test: (i) => i.cefr === 'A1' },
  { id: 'a2', label: 'A2', test: (i) => i.cefr === 'A2' },
  { id: 'b1', label: 'B1', test: (i) => i.cefr === 'B1' },
  { id: 'b2', label: 'B2', test: (i) => i.cefr === 'B2' },
  { id: 'verb', label: 'Verben', test: (i) => i.pos === 'verb' || i.pos === 'phrasal_verb' },
  { id: 'noun', label: 'Substantive', test: (i) => i.pos === 'noun' },
  { id: 'adjective', label: 'Adjektive', test: (i) => i.pos === 'adjective' || i.pos === 'adverb' },
  { id: 'phrase', label: 'Redewendungen', test: (i) => isPhrase(i.pos) },
];

const PAGE = 60;

function fold(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'");
}

/** Relevance: exact word > word starts with query > meaning match > anywhere (examples, notes). */
function score(item: Item, q: string, wordStart: RegExp): number {
  const en = fold(item.english).replace(/^to /, '');
  const de = fold(item.german);
  if (en === q || baseKey(item.english) === q) return 100;
  if (en.startsWith(q)) return 80;
  if (wordStart.test(en)) return 70;
  if (de.split(/[,;]\s*/).some((m) => m.trim() === q)) return 65;
  if (de.includes(q)) return 50;
  if (en.includes(q)) return 45;
  const rest = fold([item.example, item.exampleDe, item.usage, item.note, item.personalNote, ...(item.collocations ?? [])].filter(Boolean).join(' '));
  return rest.includes(q) ? 20 : 0;
}

export function Dictionary({ initialFilter, onOpen, onAdd }: { initialFilter?: string; onOpen: (id: string) => void; onAdd: (prefill?: string) => void }) {
  const { items } = useApp();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(FILTERS.some((f) => f.id === initialFilter) ? (initialFilter as Filter) : 'all');
  const [limit, setLimit] = useState(PAGE);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, items.filter(f.test).length])), [items]);

  // keeps typing smooth on phones while ~6,000 entries are searched
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => {
    const test = FILTERS.find((f) => f.id === filter)!.test;
    const q = fold(deferredQuery.trim()).replace(/^to /, '');
    const wordStart = new RegExp(`\\b${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    const list = items.filter(test);
    if (!q) {
      // own and recently learned first, then the learning path order
      return list.sort((a, b) => statusOrder(a) - statusOrder(b) || (b.lastReviewedAt ?? 0) - (a.lastReviewedAt ?? 0) || (a.pathIndex ?? -1) - (b.pathIndex ?? -1));
    }
    return list
      .map((i) => [i, score(i, q, wordStart)] as const)
      .filter(([, s]) => s > 0)
      .sort((a, b) => b[1] - a[1] || a[0].english.length - b[0].english.length)
      .map(([i]) => i);
  }, [items, filter, deferredQuery]);

  return (
    <div className="page dictionary">
      <header className="page-head row">
        <h1>Wörterbuch</h1>
        <button className="btn btn-primary" onClick={() => onAdd()}>
          + Eigene Vokabel hinzufügen
        </button>
      </header>
      <input
        className="search"
        type="search"
        placeholder="Englisch oder Deutsch suchen … (auch in Beispielsätzen)"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(PAGE);
        }}
        aria-label="Suche"
      />
      <div className="filters" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            role="tab"
            aria-selected={filter === f.id}
            className={`filter ${filter === f.id ? 'active' : ''}`}
            onClick={() => {
              setFilter(f.id);
              setLimit(PAGE);
              navigate('dictionary', f.id === 'all' ? undefined : f.id);
            }}
          >
            {f.label} <span className="count">{counts[f.id]}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{results.length} Einträge</p>
      <ul className="entry-list">
        {results.slice(0, limit).map((i) => (
          <li key={i.id}>
            <button className="entry" onClick={() => onOpen(i.id)}>
              <div className="entry-main">
                <span className="entry-en" lang="en">
                  {i.english}
                </span>
                <span className="entry-de">{i.german}</span>
              </div>
              <div className="entry-meta">
                <PosTag item={i} />
                <StatusBadge item={i} />
              </div>
            </button>
          </li>
        ))}
      </ul>
      {results.length > limit && (
        <button className="btn btn-block" onClick={() => setLimit((l) => l + PAGE)}>
          Weitere {Math.min(PAGE, results.length - limit)} anzeigen
        </button>
      )}
      {!results.length && (
        <div className="card empty">
          <p>Nichts gefunden.</p>
          <button className="btn" onClick={() => onAdd(query.trim())}>
            „{query}“ als eigene Vokabel hinzufügen
          </button>
        </div>
      )}
    </div>
  );
}

function statusOrder(i: Item) {
  const order: Record<string, number> = { learning: 0, mastered: 1, new: 2 };
  return (i.source === 'custom' ? -1 : 0) + order[i.status];
}

