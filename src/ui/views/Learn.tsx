// Today's learning session. Every answer is written to the database immediately,
// so closing the browser mid-session resumes exactly at the same card.

import { useCallback, useEffect, useState } from 'react';
import { planProgress } from '../../domain/plan';
import { chooseQuizType } from '../../domain/quiz';
import type { IntroAction } from '../../domain/session';
import type { Rating } from '../../domain/types';
import * as repo from '../../services/repo';
import { ItemView, ProgressBar } from '../components';
import { navigate, useApp } from '../store';
import { QuizCard, useCardTimer } from './QuizCard';

export function Learn() {
  const { plan, byId, settings, refresh, setPlan, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const head = plan?.queue[0];
  const item = head ? byId.get(head.itemId) : undefined;
  const cardKey = head ? `${head.itemId}-${head.kind}-${head.retry ?? 0}-${plan?.queue.length}` : 'none';
  const elapsed = useCardTimer(cardKey);

  const answer = useCallback(
    async (kind: 'intro' | 'quiz', value: IntroAction | Rating, quizType?: ReturnType<typeof chooseQuizType>) => {
      if (!plan || busy) return;
      setBusy(true);
      try {
        const { plan: next } = await repo.answerCard(plan.date, kind, value, { durationMs: elapsed(), quizType });
        setPlan(next);
        if (value === 'mastered') toast('Als sicher beherrscht markiert – bleibt im Wörterbuch erhalten.');
        await refresh();
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Fehler beim Speichern');
        await refresh();
      } finally {
        setBusy(false);
        window.scrollTo({ top: 0 });
      }
    },
    [plan, busy, elapsed, setPlan, refresh, toast],
  );

  // a card whose item disappeared (deleted) is skipped by the repository
  useEffect(() => {
    if (head && !item && !busy) void answer('quiz', 'good');
  }, [head, item, busy, answer]);

  if (!plan) return null;
  const progress = planProgress(plan);

  if (!head) {
    return (
      <div className="page learn">
        <div className="card done-card">
          <div className="done-icon big" aria-hidden>
            ✓
          </div>
          <h1>Geschafft!</h1>
          <p className="muted">Dein Tageslernplan ist abgeschlossen ({progress.total} Lernschritte).</p>
          <button className="btn btn-primary" onClick={() => navigate('today')}>
            Zur Übersicht
          </button>
        </div>
      </div>
    );
  }
  if (!item) return null;

  const quizType = chooseQuizType(item, settings.quizTypes, plan.date + (head.retry ?? 0));

  return (
    <div className="page learn">
      <div className="learn-top">
        <button className="link-btn" onClick={() => navigate('today')}>
          ← Übersicht
        </button>
        <span className="learn-count">
          {progress.done} / {progress.total}
        </span>
      </div>
      <ProgressBar value={progress.done} max={progress.total} />

      {head.kind === 'intro' ? (
        <IntroCard key={cardKey} itemId={item.id} busy={busy} onAnswer={(a) => answer('intro', a)} />
      ) : (
        <QuizCard key={cardKey} item={item} type={quizType} busy={busy} onRate={(r) => answer('quiz', r, quizType)} />
      )}
      {head.retry ? <p className="muted center small">Wiederholung – dieses Wort fiel dir vorhin schwer.</p> : null}
    </div>
  );
}

function IntroCard({ itemId, busy, onAnswer }: { itemId: string; busy: boolean; onAnswer: (a: IntroAction) => void }) {
  const { byId } = useApp();
  const item = byId.get(itemId)!;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === '1') onAnswer('hard');
      if (e.key === '2' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onAnswer('continue');
      }
      if (e.key === '3') onAnswer('mastered');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onAnswer]);

  return (
    <div className="card learn-card">
      <div className="card-top">
        <span className="chip chip-new">Neu</span>
        {(item.difficult || item.source === 'custom') && (
          <span className="badges">
            {item.difficult && <span className="badge badge-hard">Schwierig</span>}
            {item.source === 'custom' && <span className="badge badge-own">Eigene</span>}
          </span>
        )}
      </div>
      <ItemView item={item} />
      <div className="rate">
        <p className="rate-q">Gleich wirst du dazu abgefragt.</p>
        <div className="rate-buttons">
          <button className="btn btn-hard" disabled={busy} onClick={() => onAnswer('hard')}>
            <span className="rate-key">1</span> ✗ Dieses Wort fällt mir schwer
          </button>
          <button className="btn btn-good" disabled={busy} onClick={() => onAnswer('continue')}>
            <span className="rate-key">2</span> Verstanden, weiter
          </button>
          <button className="btn btn-mastered" disabled={busy} onClick={() => onAnswer('mastered')}>
            <span className="rate-key">3</span> ✓ Dieses Wort kann ich bereits sicher
          </button>
        </div>
      </div>
    </div>
  );
}
