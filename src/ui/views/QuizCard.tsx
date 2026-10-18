// One quiz card: question → (optional typed answer) → "Lösung anzeigen" → self-assessment.
// Revealing the solution and rating the learning status are two separate steps.

import { useEffect, useRef, useState } from 'react';
import { buildQuestion, checkTyped, type Question } from '../../domain/quiz';
import type { Item, QuizType, Rating } from '../../domain/types';
import { ItemView, StatusBadge } from '../components';

const TYPE_LABEL: Record<QuizType, string> = {
  'de-en': 'Deutsch → Englisch',
  'en-de': 'Englisch → Deutsch',
  cloze: 'Lückentext',
};

export function QuizCard({ item, type, onRate, busy }: { item: Item; type: QuizType; onRate: (r: Rating) => void; busy: boolean }) {
  const q: Question = buildQuestion(item, type);
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const result = revealed && typed.trim() ? checkTyped(typed, q.answer) : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return;
      const inInput = (e.target as HTMLElement)?.tagName === 'INPUT';
      if (!revealed && e.key === 'Enter') {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && !inInput) {
        if (e.key === '1') onRate('hard');
        // Enter only reveals – rating is a separate, deliberate step
        if (e.key === '2' || e.key === ' ') {
          e.preventDefault();
          onRate('good');
        }
        if (e.key === '3') onRate('mastered');
      } else if (revealed && inInput && e.key === 'Enter') {
        e.preventDefault();
        (e.target as HTMLInputElement).blur();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [revealed, busy, onRate]);

  return (
    <div className="card learn-card">
      <div className="card-top">
        <span className="chip">{TYPE_LABEL[q.type]}</span>
        <StatusBadge item={item} />
      </div>
      <p className="instruction">{q.instruction}</p>
      <div className={`prompt ${q.type === 'cloze' ? 'prompt-sentence' : ''}`} lang={q.type === 'de-en' ? 'de' : 'en'}>
        {q.prompt}
      </div>
      {q.hint && <p className="prompt-hint" lang={q.type === 'en-de' ? 'en' : 'de'}>{q.hint}</p>}

      {!revealed ? (
        <>
          <input
            ref={inputRef}
            className="answer-input"
            placeholder="Antwort eintippen (optional) …"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            lang={q.type === 'en-de' ? 'de' : 'en'}
          />
          <button className="btn btn-primary btn-big" onClick={() => setRevealed(true)}>
            Lösung anzeigen
          </button>
          <p className="kbd-hint">Enter = Lösung anzeigen</p>
        </>
      ) : (
        <>
          {result && (
            <p className={`typed-result typed-${result}`}>
              {result === 'match' ? '✓ Deine Antwort stimmt überein.' : result === 'close' ? '≈ Fast richtig – schau genau hin.' : `Deine Antwort: „${typed}“`}
            </p>
          )}
          <div className="solution">
            {q.type === 'cloze' && (
              <p className="solution-answer">
                Lösung: <strong lang="en">{q.answer}</strong>
              </p>
            )}
            <ItemView item={item} />
          </div>
          <RateButtons onRate={onRate} busy={busy} />
        </>
      )}
    </div>
  );
}

export function RateButtons({ onRate, busy, goodLabel = 'Gewusst' }: { onRate: (r: Rating) => void; busy: boolean; goodLabel?: string }) {
  return (
    <div className="rate">
      <p className="rate-q">Wie gut kannst du es?</p>
      <div className="rate-buttons">
        <button className="btn btn-hard" disabled={busy} onClick={() => onRate('hard')}>
          <span className="rate-key">1</span> ✗ Dieses Wort fällt mir schwer
        </button>
        <button className="btn btn-good" disabled={busy} onClick={() => onRate('good')}>
          <span className="rate-key">2</span> {goodLabel}
        </button>
        <button className="btn btn-mastered" disabled={busy} onClick={() => onRate('mastered')}>
          <span className="rate-key">3</span> ✓ Dieses Wort kann ich bereits sicher
        </button>
      </div>
    </div>
  );
}

/** Measures active time on a card (pauses while the tab is hidden). */
export function useCardTimer(key: string) {
  const start = useRef(Date.now());
  const acc = useRef(0);
  useEffect(() => {
    start.current = Date.now();
    acc.current = 0;
    const onVis = () => {
      if (document.hidden) acc.current += Date.now() - start.current;
      else start.current = Date.now();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [key]);
  return () => acc.current + (document.hidden ? 0 : Date.now() - start.current);
}
