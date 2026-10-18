// Extra practice outside the daily plan (e.g. all difficult words).
// "fällt mir schwer" / "kann ich sicher" are stored; "gewusst" is logged only,
// so extra practice never pushes reviews further into the future.

import { useMemo, useState } from 'react';
import { chooseQuizType, hashString } from '../../domain/quiz';
import type { Item, Rating } from '../../domain/types';
import * as repo from '../../services/repo';
import { ProgressBar } from '../components';
import { navigate, useApp } from '../store';
import { QuizCard, useCardTimer } from './QuizCard';

const MODES: Record<string, { title: string; filter: (i: Item) => boolean }> = {
  difficult: { title: 'Schwierige Wörter üben', filter: (i) => i.difficult && i.status !== 'mastered' },
  learning: { title: 'Wortschatz in Wiederholung üben', filter: (i) => i.status === 'learning' },
  custom: { title: 'Eigene Vokabeln üben', filter: (i) => i.source === 'custom' && i.status === 'learning' },
};

export function Practice({ mode }: { mode?: string }) {
  const { items, byId, settings, refresh, toast, today } = useApp();
  const cfg = MODES[mode ?? 'difficult'] ?? MODES.difficult;
  // fixed list for this practice run; difficult first, then a stable shuffle
  const [ids] = useState(() =>
    items
      .filter(cfg.filter)
      .sort((a, b) => Number(b.difficult) - Number(a.difficult) || hashString(a.id + today) - hashString(b.id + today))
      .slice(0, 30)
      .map((i) => i.id),
  );
  const [pos, setPos] = useState(0);
  const [busy, setBusy] = useState(false);
  const item = byId.get(ids[pos]);
  const elapsed = useCardTimer(`${pos}`);
  const type = useMemo(() => (item ? chooseQuizType(item, settings.quizTypes, `practice${pos}`) : 'de-en'), [item, settings.quizTypes, pos]);

  async function rate(r: Rating) {
    if (!item) return;
    setBusy(true);
    try {
      await repo.practiceRate(item.id, r, elapsed(), type);
      await refresh();
      setPos((p) => p + 1);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Fehler');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page learn">
      <div className="learn-top">
        <button className="link-btn" onClick={() => navigate('today')}>
          ← Übersicht
        </button>
        <span className="learn-count">
          {Math.min(pos, ids.length)} / {ids.length}
        </span>
      </div>
      <h1 className="practice-title">{cfg.title}</h1>
      <ProgressBar value={pos} max={ids.length} />
      {!ids.length ? (
        <div className="card empty">Keine passenden Wörter zum Üben vorhanden.</div>
      ) : pos >= ids.length || !item ? (
        <div className="card done-card">
          <div className="done-icon big">✓</div>
          <h2>Übung beendet</h2>
          <button className="btn btn-primary" onClick={() => navigate('today')}>
            Zur Übersicht
          </button>
        </div>
      ) : (
        <QuizCard key={pos} item={item} type={type} busy={busy} onRate={rate} />
      )}
    </div>
  );
}
